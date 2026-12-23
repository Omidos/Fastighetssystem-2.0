import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Property,
  WorkspaceAttachment,
  WorkspaceAttachmentScope,
  WorkspaceAttachmentVersion,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_TEMPLATES,
  formatAttachmentBytes,
  joinFolderPath,
  normalizeFolderPath,
  textToDataUrl,
} from '../utils/attachmentUtils.ts';
import {
  AlertTriangle,
  ChevronRight,
  Download,
  Eye,
  File as FileIcon,
  FileCode,
  FileImage,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  FolderSync,
  History,
  MoreVertical,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { detectDocumentFormat } from '../utils/localDocumentEngine.ts';
import { DOCUMENT_CATEGORY_LABELS, type DocumentCategory } from '../utils/documentMatcher.ts';
import { ReassignLinkedFileModal, type ReassignLinkedFileTarget } from './ReassignLinkedFileModal.tsx';
import { UniversalDocumentPreviewModal } from './UniversalDocumentPreviewModal.tsx';
import { CameraCaptureButton } from './CameraCaptureButton.tsx';

interface EntityFilesPanelProps {
  scope: WorkspaceAttachmentScope;
  parentId: string;
  entityTitle?: string;
  propertyName?: string;
  properties?: Property[];
  activeUserName?: string;
  canEdit?: boolean;
  onFileEvent?: (text: string) => Promise<void> | void;
  title?: string;
  simpleMode?: boolean;
  meetingAction?: React.ReactNode;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Kunde inte läsa filen ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function decodeTextDataUrl(dataUrl?: string): string {
  if (!dataUrl) return '';
  try {
    const idx = dataUrl.indexOf('base64,');
    if (idx === -1) return dataUrl;
    const b64 = dataUrl.slice(idx + 7);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function formatDateTimeShort(iso: string): string {
  if (!iso) return '–';
  if (iso.includes('T') && iso.length >= 16) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso.slice(0, 16);
}

function triggerDownload(dataUrl: string | undefined, fileName: string): void {
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName || 'dokument';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export const EntityFilesPanel: React.FC<EntityFilesPanelProps> = ({
  scope,
  parentId,
  entityTitle,
  propertyName,
  properties = [],
  activeUserName = 'Lokalsamordnare',
  canEdit = true,
  onFileEvent,
  title = 'Filer',
  simpleMode = false,
  meetingAction,
}) => {
  const meetingFiles = meetingAction !== undefined;
  const [items, setItems] = useState<WorkspaceAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentFolder, setCurrentFolder] = useState<string>('/');
  const [isDragging, setIsDragging] = useState(false);

  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [reassignTarget, setReassignTarget] = useState<ReassignLinkedFileTarget | null>(null);
  const [previewItem, setPreviewItem] = useState<{
    title: string;
    fileName: string;
    mimeType: string;
    version: string;
    dataUrl?: string;
    url?: string;
  } | null>(null);

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const versionTargetIdRef = useRef<string | null>(null);

  const loadFiles = useCallback(async () => {
    if (!parentId) return;
    setLoading(true);
    setError(null);
    try {
      const list = await api.getAttachments(scope, parentId);
      setItems(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte hämta filer');
    } finally {
      setLoading(false);
    }
  }, [scope, parentId]);

  useEffect(() => {
    setCurrentFolder('/');
    setOpenMenuId(null);
    setExpandedHistoryId(null);
    setConfirmDeleteId(null);
    loadFiles();
  }, [loadFiles]);

  useEffect(() => {
    if (!previewItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewItem]);

  useEffect(() => {
    if (!openMenuId && !templateMenuOpen) return;
    const onDown = () => {
      setOpenMenuId(null);
      setTemplateMenuOpen(false);
    };
    window.addEventListener('click', onDown);
    return () => window.removeEventListener('click', onDown);
  }, [openMenuId, templateMenuOpen]);

  const currentItems = useMemo(() => {
    if (simpleMode) {
      return items
        .filter((item) => !item.isFolder && (!meetingFiles || item.folderPath === '/Möten'))
        .sort((a, b) => a.title.localeCompare(b.title, 'sv'));
    }
    const norm = normalizeFolderPath(currentFolder);
    return items
      .filter((item) => normalizeFolderPath(item.folderPath) === norm || (norm === '/' && scope === 'project' && item.folderPath === '/Möten') || (norm === '/' && item.linkMode === 'linked'))
      .sort((a, b) => {
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
        return a.title.localeCompare(b.title, 'sv');
      });
  }, [items, currentFolder, simpleMode, meetingFiles, scope]);

  const breadcrumbs = useMemo(() => {
    const norm = normalizeFolderPath(currentFolder);
    if (norm === '/') return [{ label: 'Rot', path: '/' }];
    const parts = norm.split('/').filter(Boolean);
    const list = [{ label: 'Rot', path: '/' }];
    let acc = '';
    for (const seg of parts) {
      acc = `${acc}/${seg}`;
      list.push({ label: seg, path: acc });
    }
    return list;
  }, [currentFolder]);

  const [diskFolder, setDiskFolder] = useState<string>('dokumentation');

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    if (!canEdit || !parentId) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);

    for (const file of files) {
      if (meetingFiles && !/\.(docx?|pdf)$/i.test(file.name)) {
        setError('Välj en Word-fil eller PDF.');
        continue;
      }
      if (file.size > ATTACHMENT_MAX_BYTES) {
        setError(
          `Filen "${file.name}" (${formatAttachmentBytes(file.size)}) överskrider maxgränsen 2,5 MB.`
        );
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const targetFolder = file.type.startsWith('image/') && diskFolder === 'dokumentation' ? 'bilder' : diskFolder;
        let storedDisk: { url: string; relativePath: string; folder: string } | null = null;
        try {
          const diskRes = await api.storeAttachmentOnDisk({
            folder: targetFolder,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            base64: dataUrl,
            entityType: scope,
            entityId: parentId,
          });
          storedDisk = {
            url: diskRes.url,
            relativePath: diskRes.record.relativePath,
            folder: diskRes.record.folder,
          };
        } catch {
          // Fallback to embedded dataUrl when running standalone without server disk storage.
        }
        const effectiveFolderPath = meetingFiles ? '/Möten' : storedDisk ? `/data/attachments/${storedDisk.folder}` : currentFolder;
        const existingSame = items.find(
          (i) =>
            !i.isFolder &&
            normalizeFolderPath(i.folderPath) === normalizeFolderPath(effectiveFolderPath) &&
            i.fileName.toLowerCase() === file.name.toLowerCase()
        );
        if (existingSame) {
          const updated = await api.addAttachmentVersion(existingSame.id, {
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSizeBytes: file.size,
            dataUrl,
            url: storedDisk?.url,
            uploadedBy: activeUserName,
          });
          setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          await onFileEvent?.(
            `Laddade upp ny version v${updated.version} av "${updated.fileName}".`
          );
        } else {
          const created = await api.createAttachment({
            scope,
            parentId,
            folderPath: effectiveFolderPath,
            isFolder: false,
            title: file.name,
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            fileSizeBytes: file.size,
            dataUrl,
            url: storedDisk?.url,
            uploadedBy: activeUserName,
          });
          setItems((prev) => [created, ...prev]);
          await onFileEvent?.(`Bifogade fil "${created.fileName}" (v${created.version}).`);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : `Kunde inte spara ${file.name}`);
      }
    }
  };

  const handleUploadNewVersionFor = async (attachmentId: string, file: File) => {
    setError(null);
    if (meetingFiles && !/\.(docx?|pdf)$/i.test(file.name)) {
      setError('Välj en Word-fil eller PDF.');
      return;
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      setError(
        `Filen "${file.name}" (${formatAttachmentBytes(file.size)}) överskrider maxgränsen 2,5 MB.`
      );
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const updated = await api.addAttachmentVersion(attachmentId, {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
        dataUrl,
        uploadedBy: activeUserName,
      });
      setItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setExpandedHistoryId(updated.id);
      await onFileEvent?.(
        `Laddade upp version v${updated.version} för "${updated.title}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte ladda upp ny version');
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderName.trim().replace(/[/\\]+/g, '-');
    if (!cleaned || !canEdit) return;
    setError(null);
    const duplicate = currentItems.some(
      (i) => i.isFolder && i.title.toLowerCase() === cleaned.toLowerCase()
    );
    if (duplicate) {
      setError(`Mappen "${cleaned}" finns redan i denna vy.`);
      return;
    }
    try {
      const created = await api.createAttachment({
        scope,
        parentId,
        folderPath: currentFolder,
        isFolder: true,
        title: cleaned,
        fileName: cleaned,
        uploadedBy: activeUserName,
      });
      setItems((prev) => [created, ...prev]);
      setNewFolderName('');
      setNewFolderOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte skapa mapp');
    }
  };

  const handleCreateFromTemplate = async (templateId: string) => {
    const tpl = ATTACHMENT_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl || !canEdit) return;
    setTemplateMenuOpen(false);
    setError(null);
    const dateIso = new Date().toISOString();
    const content = tpl.buildContent({
      scope,
      entityTitle,
      propertyName,
      authorName: activeUserName,
      dateIso,
    });
    const dataUrl = textToDataUrl(content);
    const sizeBytes = new TextEncoder().encode(content).length;
    try {
      const created = await api.createAttachment({
        scope,
        parentId,
        folderPath: currentFolder,
        isFolder: false,
        title: tpl.fileName,
        fileName: tpl.fileName,
        mimeType: 'text/plain;charset=utf-8',
        fileSizeBytes: sizeBytes,
        dataUrl,
        templateType: tpl.id,
        uploadedBy: activeUserName,
        notes: `Skapad från mall: ${tpl.label}`,
      });
      setItems((prev) => [created, ...prev]);
      await onFileEvent?.(`Skapade "${created.fileName}" från mall (${tpl.label}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte skapa malldokument');
    }
  };

  const handleDelete = async (item: WorkspaceAttachment) => {
    setError(null);
    try {
      await api.deleteAttachment(item.id);
      setItems((prev) => {
        if (!item.isFolder) return prev.filter((x) => x.id !== item.id);
        const full = joinFolderPath(item.folderPath, item.title);
        return prev.filter(
          (x) =>
            x.id !== item.id &&
            x.folderPath !== full &&
            !x.folderPath.startsWith(`${full}/`)
        );
      });
      setConfirmDeleteId(null);
      setOpenMenuId(null);
      await onFileEvent?.(
        item.isFolder
          ? `Raderade mappen "${item.title}".`
          : `Raderade filen "${item.fileName}".`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte radera objektet');
    }
  };

  const openFilePreview = (
    itemTitle: string,
    fileName: string,
    mimeType: string,
    version: string,
    dataUrl?: string,
    url?: string
  ) => {
    const source = dataUrl || url;
    if (!source) return;
    const fmt = detectDocumentFormat(mimeType, fileName);
    if (fmt !== 'unknown') {
      setPreviewItem({
        title: itemTitle,
        fileName,
        mimeType,
        version,
        ...(dataUrl ? { dataUrl } : {}),
        ...(url ? { url } : {}),
      });
    } else {
      triggerDownload(source, fileName);
    }
  };

  const renderFileIcon = (item: WorkspaceAttachment) => {
    if (item.isFolder) {
      return <Folder className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-warn)' }} />;
    }
    const fmt = detectDocumentFormat(item.mimeType, item.fileName);
    if (fmt === 'image') {
      return <FileImage className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />;
    }
    if (fmt === 'pdf') {
      return <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-danger)' }} />;
    }
    if (fmt === 'excel') {
      return <FileSpreadsheet className="w-4 h-4 shrink-0 text-emerald-700" />;
    }
    if (fmt === 'word') {
      return <FileText className="w-4 h-4 shrink-0 text-blue-700" />;
    }
    if (fmt === 'text') {
      return <FileCode className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />;
    }
    return <FileIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} />;
  };

  return (
    <div
      onDragEnter={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragging(false);
      }}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) {
          handleFilesSelected(e.dataTransfer.files);
        }
      }}
      className="rounded-xl overflow-hidden flex flex-col transition-colors"
      style={{
        backgroundColor: isDragging ? 'var(--ds-accent-soft)' : 'var(--ds-surface)',
        border: isDragging
          ? '1px dashed var(--ds-accent)'
          : '1px solid var(--ds-border)',
        borderRadius: 'var(--ds-radius)',
        boxShadow: 'var(--ds-shadow)',
      }}
    >
      {/* Hidden file inputs */}
      <input
        ref={uploadInputRef}
        type="file"
        accept={meetingFiles ? ".doc,.docx,.pdf" : undefined}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={versionInputRef}
        accept={meetingFiles ? ".doc,.docx,.pdf" : undefined}
        type="file"
        className="hidden"
        onChange={(e) => {
          const targetId = versionTargetIdRef.current;
          const file = e.target.files?.[0];
          if (targetId && file) {
            handleUploadNewVersionFor(targetId, file);
          }
          e.target.value = '';
          versionTargetIdRef.current = null;
        }}
      />

      {/* Header */}
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
        style={
          !simpleMode || loading || currentItems.length > 0
            ? { borderBottom: '1px solid var(--ds-border-soft)' }
            : undefined
        }
      >
        <div className="flex items-center gap-2 min-w-0">
          <h3
            className="text-sm font-semibold tracking-tight"
            style={{ color: 'var(--ds-ink)' }}
          >
            {title}
          </h3>
          <span
            className="font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--ds-muted)' }}
          >
            ({simpleMode ? currentItems.length : items.filter((i) => !i.isFolder).length})
          </span>
        </div>

        {meetingFiles ? (
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button type="button" className="ds-btn-secondary inline-flex items-center gap-2 text-xs"
                title="Word eller PDF, max 2,5 MB per fil" onClick={() => uploadInputRef.current?.click()}>
                <Upload className="w-4 h-4" /> Bifoga
              </button>
            )}
            {meetingAction}
          </div>
        ) : simpleMode ? (
          canEdit ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => uploadInputRef.current?.click()}
                title="Ladda upp"
                aria-label="Ladda upp"
                className="ds-no-touch-min inline-flex items-center justify-center p-1.5 cursor-pointer transition-colors hover:opacity-85"
                style={{
                  color: 'var(--ds-accent)',
                  border: '1px solid var(--ds-border)',
                  backgroundColor: 'var(--ds-surface-2)',
                  borderRadius: 'var(--ds-btn-r)',
                }}
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <CameraCaptureButton
                onCapture={async (file) => {
                  await handleFilesSelected([file]);
                }}
              />
            </div>
          ) : null
        ) : (
          <span className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
            Max 2,5 MB/fil
          </span>
        )}
      </div>

      {/* Action toolbar (Ny mapp, Ladda upp, Nytt från mall) — endast i fullt läge */}
      {canEdit && !simpleMode && (
        <div
          className="px-4 py-2 flex flex-wrap items-center gap-1.5 relative"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderBottom: '1px solid var(--ds-border-soft)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setNewFolderOpen((v) => !v);
              setTemplateMenuOpen(false);
            }}
            className="ds-no-touch-min inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors hover:opacity-85"
            style={{
              color: 'var(--ds-ink)',
              border: '1px solid var(--ds-border)',
              backgroundColor: 'var(--ds-surface)',
              borderRadius: 'var(--ds-btn-r)',
            }}
          >
            <FolderPlus className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
            <span>Ny mapp</span>
          </button>

          <select
            value={diskFolder}
            onChange={(e) => setDiskFolder(e.target.value)}
            title="Välj målmapp under data/attachments/"
            aria-label="Välj målmapp under data/attachments/"
            className="ds-input !py-1 !px-2 text-xs w-auto"
          >
            {['avtal', 'ritningar', 'garanti', 'dokumentation', 'lathundar', 'bilder', 'ovrigt'].map((f) => (
              <option key={f} value={f}>
                data/attachments/{f}/
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            title={`Ladda upp fil eller bild till data/attachments/${diskFolder}/`}
            aria-label={`Ladda upp fil eller bild till data/attachments/${diskFolder}/`}
            className="ds-no-touch-min inline-flex items-center justify-center p-1.5 text-xs font-medium cursor-pointer transition-colors hover:opacity-85"
            style={{
              color: 'var(--ds-ink)',
              border: '1px solid var(--ds-border)',
              backgroundColor: 'var(--ds-surface)',
              borderRadius: 'var(--ds-btn-r)',
            }}
          >
            <Upload className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
          </button>

          <CameraCaptureButton
            onCapture={async (file) => {
              await handleFilesSelected([file]);
            }}
          />

          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setTemplateMenuOpen((v) => !v)}
              className="ds-no-touch-min inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors hover:opacity-85"
              style={{
                color: 'var(--ds-ink)',
                border: '1px solid var(--ds-border)',
                backgroundColor: 'var(--ds-surface)',
                borderRadius: 'var(--ds-btn-r)',
              }}
            >
              <FilePlus2 className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Nytt från mall</span>
            </button>

            {templateMenuOpen && (
              <div
                className="absolute left-0 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-lg py-1 z-30 shadow-lg"
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                {ATTACHMENT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleCreateFromTemplate(tpl.id)}
                    className="ds-no-touch-min w-full px-3 py-2 text-left text-xs flex flex-col gap-0.5 cursor-pointer hover:opacity-80"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    <span className="font-semibold">{tpl.label}</span>
                    <span
                      className="text-[11px] font-mono"
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      {tpl.fileName}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* New folder inline bar */}
      {!simpleMode && newFolderOpen && (
        <form
          onSubmit={handleCreateFolder}
          className="px-4 py-2.5 flex items-center gap-2"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderBottom: '1px solid var(--ds-border-soft)',
          }}
        >
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Mappnamn (t.ex. Besiktningsfoton)..."
            className="flex-1 px-2.5 py-1.5 text-xs rounded-lg focus:outline-none"
            style={{
              backgroundColor: 'var(--ds-surface)',
              color: 'var(--ds-ink)',
              border: '1px solid var(--ds-border)',
            }}
            autoFocus
          />
          <button
            type="submit"
            disabled={!newFolderName.trim()}
            className="ds-btn-primary px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            Skapa
          </button>
          <button
            type="button"
            onClick={() => {
              setNewFolderOpen(false);
              setNewFolderName('');
            }}
            className="p-1.5 cursor-pointer"
            style={{ color: 'var(--ds-muted)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      {/* Breadcrumbs when inside folder */}
      {!simpleMode && breadcrumbs.length > 1 && (
        <div
          className="px-4 py-1.5 flex flex-wrap items-center gap-1 text-xs"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderBottom: '1px solid var(--ds-border-soft)',
            color: 'var(--ds-muted)',
          }}
        >
          {breadcrumbs.map((bc, idx) => (
            <React.Fragment key={bc.path}>
              {idx > 0 && <ChevronRight className="w-3 h-3 opacity-60" />}
              <button
                type="button"
                onClick={() => setCurrentFolder(bc.path)}
                className="ds-no-touch-min hover:underline cursor-pointer font-medium"
                style={{
                  color:
                    idx === breadcrumbs.length - 1 ? 'var(--ds-ink)' : 'var(--ds-accent)',
                }}
              >
                {bc.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Inline error */}
      {error && (
        <div
          className="mx-4 mt-3 px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--ds-surface-3)',
            border: '1px solid var(--ds-danger)',
            color: 'var(--ds-danger)',
          }}
        >
          <span className="flex items-center gap-1.5 font-medium">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="ds-no-touch-min p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* File table */}
      <div className="overflow-x-auto">
        {loading ? (
          <p className="py-6 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
            Laddar filer...
          </p>
        ) : currentItems.length === 0 ? (
          simpleMode ? null : (
            <div className="px-4 py-7 text-center space-y-1.5">
              <Folder
                className="w-7 h-7 mx-auto opacity-45"
                style={{ color: 'var(--ds-muted)' }}
              />
              <p className="text-xs font-medium" style={{ color: 'var(--ds-ink)' }}>
                {currentFolder === '/' ? 'Mappen är tom' : `Mappen "${currentFolder}" är tom`}
              </p>
              {canEdit && (
                <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  Dra och släpp filer här eller klicka Ladda upp / Nytt från mall.
                </p>
              )}
            </div>
          )
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr
                style={{
                  borderBottom: '1px solid var(--ds-border-soft)',
                  color: 'var(--ds-muted)',
                }}
              >
                <th className="py-2 pl-4 pr-2 font-medium">Filnamn</th>
                <th className="py-2 px-2 font-medium w-16">Version</th>
                <th className="py-2 px-2 font-medium w-32 hidden sm:table-cell">Skapad</th>
                <th className="py-2 pr-3 pl-1 w-9" aria-label="Åtgärder" />
              </tr>
            </thead>
            <tbody>
              {currentItems.map((item) => {
                const versionCount = item.versions?.length || 1;
                const isHistoryOpen = expandedHistoryId === item.id;
                const isConfirmDelete = confirmDeleteId === item.id;
                return (
                  <React.Fragment key={item.id}>
                    <tr
                      className="transition-colors"
                      style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                    >
                      <td className="py-2 pl-4 pr-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {renderFileIcon(item)}
                          <button
                            type="button"
                            onClick={() => {
                              if (item.isFolder) {
                                setCurrentFolder(joinFolderPath(item.folderPath, item.title));
                              } else {
                                openFilePreview(
                                  item.title,
                                  item.fileName,
                                  item.mimeType,
                                  item.version,
                                  item.dataUrl,
                                  item.url
                                );
                              }
                            }}
                            className="ds-no-touch-min text-left font-medium truncate hover:underline cursor-pointer"
                            style={{ color: 'var(--ds-ink)' }}
                            title={item.isFolder ? `Öppna mapp ${item.title}` : item.relativePath || item.fileName}
                          >
                            {item.isFolder ? item.title : item.fileName}
                          </button>
                          {item.linkMode === 'linked' && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0"
                              style={{
                                backgroundColor: 'color-mix(in srgb, var(--ds-accent) 10%, transparent)',
                                borderColor: 'var(--ds-accent-border)',
                                color: 'var(--ds-accent)',
                              }}
                              title={item.relativePath || 'Länkad fil på plats i OneDrive'}
                            >
                              Länkad{item.categoryFolder ? ` · ${DOCUMENT_CATEGORY_LABELS[item.categoryFolder as DocumentCategory] || item.categoryFolder}` : ''}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-2 font-mono tabular-nums">
                        {item.isFolder ? (
                          <span style={{ color: 'var(--ds-muted)' }}>–</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId((v) => (v === item.id ? null : item.id))
                            }
                            title="Visa versionshistorik"
                            className="ds-no-touch-min inline-flex items-center gap-1 hover:underline cursor-pointer"
                            style={{ color: 'var(--ds-accent)' }}
                          >
                            <span>{item.version}</span>
                            {versionCount > 1 && (
                              <span
                                className="text-[10px]"
                                style={{ color: 'var(--ds-muted)' }}
                              >
                                ({versionCount})
                              </span>
                            )}
                          </button>
                        )}
                      </td>

                      <td
                        className="py-2 px-2 font-mono text-[11px] tabular-nums hidden sm:table-cell whitespace-nowrap"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {formatDateTimeShort(item.uploadedAt)}
                      </td>

                      <td
                        className="py-2 pr-3 pl-1 text-right relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId((v) => (v === item.id ? null : item.id));
                            setConfirmDeleteId(null);
                          }}
                          aria-label="Filåtgärder"
                          className="ds-no-touch-min p-1 rounded cursor-pointer hover:opacity-80"
                          style={{ color: 'var(--ds-muted)' }}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {openMenuId === item.id && (
                          <div
                            className="absolute right-3 mt-1 w-52 rounded-lg py-1 z-30 shadow-lg text-left"
                            style={{
                              backgroundColor: 'var(--ds-surface)',
                              border: '1px solid var(--ds-border)',
                            }}
                          >
                            {!item.isFolder && (item.dataUrl || item.url) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    openFilePreview(
                                      item.title,
                                      item.fileName,
                                      item.mimeType,
                                      item.version,
                                      item.dataUrl,
                                      item.url
                                    );
                                  }}
                                  className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                  style={{ color: 'var(--ds-ink)' }}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Förhandsgranska</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    triggerDownload(item.dataUrl || item.url, item.fileName);
                                  }}
                                  className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                  style={{ color: 'var(--ds-ink)' }}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Ladda ner</span>
                                </button>
                              </>
                            )}
                            {!item.isFolder && canEdit && item.linkMode === 'linked' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setReassignTarget({
                                    fileId: item.registryFileId,
                                    attachmentId: item.id,
                                    fileName: item.fileName,
                                    relativePath: item.relativePath,
                                    linkMode: 'linked',
                                    currentPropertyId: item.parentId,
                                    currentCategory: item.categoryFolder || item.folderPath.replace(/^\/+/, '').split('/')[0] || 'ovrigt',
                                  });
                                }}
                                className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                style={{ color: 'var(--ds-ink)' }}
                              >
                                <FolderSync className="w-3.5 h-3.5" />
                                <span>Ändra koppling / Flytta</span>
                              </button>
                            )}
                            {!item.isFolder && canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  versionTargetIdRef.current = item.id;
                                  versionInputRef.current?.click();
                                }}
                                className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                style={{ color: 'var(--ds-ink)' }}
                              >
                                <Upload className="w-3.5 h-3.5" />
                                <span>Ladda upp ny version</span>
                              </button>
                            )}
                            {!item.isFolder && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setExpandedHistoryId((v) =>
                                    v === item.id ? null : item.id
                                  );
                                }}
                                className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                style={{ color: 'var(--ds-ink)' }}
                              >
                                <History className="w-3.5 h-3.5" />
                                <span>Versionshistorik ({versionCount})</span>
                              </button>
                            )}
                            {canEdit &&
                              (isConfirmDelete ? (
                                <div className="px-3 py-1.5 flex items-center gap-1.5">
                                  <PurgeOnly><button
                                    type="button"
                                    onClick={() => handleDelete(item)}
                                    className="ds-no-touch-min px-2 py-1 rounded text-[11px] font-semibold text-white cursor-pointer"
                                    style={{ backgroundColor: 'var(--ds-danger)' }}
                                  >
                                    Radera
                                  </button></PurgeOnly>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    aria-label="Stäng"
                                    className="ds-no-touch-min p-1 cursor-pointer"
                                    style={{ color: 'var(--ds-muted)' }}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <PurgeOnly><button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  className="ds-no-touch-min w-full px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:opacity-80"
                                  style={{ color: 'var(--ds-danger)' }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Radera</span>
                                </button></PurgeOnly>
                              ))}
                          </div>
                        )}
                      </td>
                    </tr>

                    {/* Expanded version history */}
                    {!item.isFolder && isHistoryOpen && (
                      <tr style={{ backgroundColor: 'var(--ds-surface-2)' }}>
                        <td colSpan={4} className="px-4 py-2.5">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px]">
                              <span
                                className="font-semibold uppercase tracking-wide"
                                style={{ color: 'var(--ds-muted)' }}
                              >
                                Versionshistorik · {item.fileName}
                              </span>
                              <button
                                type="button"
                                onClick={() => setExpandedHistoryId(null)}
                                className="ds-no-touch-min cursor-pointer hover:underline"
                                style={{ color: 'var(--ds-muted)' }}
                              >
                                Dölj
                              </button>
                            </div>
                            {(item.versions || []).map(
                              (v: WorkspaceAttachmentVersion, idx: number) => (
                                <div
                                  key={`${item.id}-v-${v.version}-${idx}`}
                                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 px-2 rounded"
                                  style={{
                                    backgroundColor: 'var(--ds-surface)',
                                    border: '1px solid var(--ds-border-soft)',
                                  }}
                                >
                                  <div className="min-w-0 flex flex-wrap items-center gap-2">
                                    <span
                                      className="font-mono font-semibold tabular-nums"
                                      style={{ color: 'var(--ds-accent)' }}
                                    >
                                      v{v.version}
                                    </span>
                                    <span
                                      className="truncate"
                                      style={{ color: 'var(--ds-ink)' }}
                                    >
                                      {v.fileName}
                                    </span>
                                    <span
                                      className="font-mono tabular-nums"
                                      style={{ color: 'var(--ds-muted)' }}
                                    >
                                      {[formatAttachmentBytes(v.fileSizeBytes), v.uploadedBy]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className="font-mono tabular-nums"
                                      style={{ color: 'var(--ds-muted)' }}
                                    >
                                      {formatDateTimeShort(v.uploadedAt)}
                                    </span>
                                    {v.dataUrl && (
                                      <button
                                        type="button"
                                        onClick={() => triggerDownload(v.dataUrl, v.fileName)}
                                        className="ds-no-touch-min inline-flex items-center gap-1 cursor-pointer hover:underline"
                                        style={{ color: 'var(--ds-accent)' }}
                                      >
                                        <Download className="w-3 h-3" />
                                        <span>Hämta</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Universal Preview Modal (Bilder, PDF, Excel, Word, Text) */}
      <UniversalDocumentPreviewModal
        document={
          previewItem
            ? {
                title: previewItem.title,
                fileName: previewItem.fileName,
                mimeType: previewItem.mimeType,
                subtitle: `Version ${previewItem.version}`,
                dataUrl: previewItem.dataUrl,
                url: previewItem.url,
              }
            : null
        }
        onClose={() => setPreviewItem(null)}
      />

      {reassignTarget && (
        <ReassignLinkedFileModal
          target={reassignTarget}
          properties={properties}
          onClose={() => setReassignTarget(null)}
          onChanged={async () => {
            await loadFiles();
          }}
        />
      )}
    </div>
  );
};
