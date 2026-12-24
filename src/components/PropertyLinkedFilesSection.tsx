import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Eye, FileText, FolderSync, Link2, Loader2 } from 'lucide-react';
import { api } from '../services/api.ts';
import type { Property, WorkspaceAttachment } from '../types/index.ts';
import { formatAttachmentBytes } from '../utils/attachmentUtils.ts';
import { DOCUMENT_CATEGORY_LABELS, type DocumentCategory } from '../utils/documentMatcher.ts';
import { ReassignLinkedFileModal, type ReassignLinkedFileTarget } from './ReassignLinkedFileModal.tsx';
import { UniversalDocumentPreviewModal } from './UniversalDocumentPreviewModal.tsx';

interface PropertyLinkedFilesSectionProps {
  propertyId: string;
  category: 'avtal' | 'ritningar';
  properties: Property[];
  canEdit?: boolean;
  title?: string;
}

export const PropertyLinkedFilesSection: React.FC<PropertyLinkedFilesSectionProps> = ({
  propertyId,
  category,
  properties,
  canEdit = true,
  title,
}) => {
  const [items, setItems] = useState<WorkspaceAttachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [reassignTarget, setReassignTarget] = useState<ReassignLinkedFileTarget | null>(null);
  const [previewItem, setPreviewItem] = useState<{
    title: string;
    fileName: string;
    mimeType: string;
    version: string;
    url?: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadLinked = useCallback(async () => {
    if (!propertyId) return;
    setLoading(true);
    try {
      const all = await api.getAttachments('property', propertyId);
      const filtered = all.filter((a) => {
        if (a.isFolder) return false;
        const cat = (a.categoryFolder || a.folderPath.replace(/^\/+/, '').split('/')[0] || '').toLowerCase();
        return a.linkMode === 'linked' && cat === category;
      });
      setItems(filtered);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [propertyId, category]);

  useEffect(() => {
    void loadLinked();
  }, [loadLinked]);

  if (!loading && items.length === 0) return null;

  const heading = title || `Länkade ${DOCUMENT_CATEGORY_LABELS[category as DocumentCategory].toLowerCase()}-filer (${items.length})`;

  return (
    <div className="ds-card p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
          <h4 className="text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
            {heading}
          </h4>
        </div>
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--ds-muted)' }} />}
      </div>

      {notice && (
        <div
          role="status"
          className="px-3 py-1.5 rounded-md border text-xs"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--ds-ok) 10%, var(--ds-surface))',
            borderColor: 'color-mix(in srgb, var(--ds-ok) 30%, transparent)',
            color: 'var(--ds-ink-strong)',
          }}
        >
          {notice}
        </div>
      )}

      <div className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
        {items.map((item) => (
          <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <FileText className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium truncate flex items-center gap-1.5" style={{ color: 'var(--ds-ink-strong)' }}>
                  <span className="truncate">{item.title || item.fileName}</span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--ds-accent) 10%, transparent)',
                      borderColor: 'var(--ds-accent-border)',
                      color: 'var(--ds-accent)',
                    }}
                  >
                    Länkad
                  </span>
                </div>
                <div className="text-[11px] font-mono truncate" style={{ color: 'var(--ds-muted)' }}>
                  {item.relativePath || item.fileName}
                  {item.fileSizeBytes > 0 ? ` · ${formatAttachmentBytes(item.fileSizeBytes)}` : ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {item.url && (
                <>
                  <IconActionButton action="preview"
                    type="button"
                    onClick={() =>
                      setPreviewItem({
                        title: item.title || item.fileName,
                        fileName: item.fileName,
                        mimeType: item.mimeType,
                        version: item.version || '1.0',
                        url: item.url,
                      })
                    }
                    className="ds-btn-secondary !px-2 !py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                    title="Förhandsgranska"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Visa</span>
                  </IconActionButton>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ds-icon-btn ds-btn-secondary"
                    aria-label="Öppna fil"
                    data-tooltip="Öppna i ny flik"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </>
              )}
              {canEdit && (
                <IconActionButton action="move"
                  type="button"
                  onClick={() =>
                    setReassignTarget({
                      fileId: item.registryFileId,
                      attachmentId: item.id,
                      fileName: item.fileName,
                      relativePath: item.relativePath,
                      linkMode: 'linked',
                      currentPropertyId: item.parentId,
                      currentCategory: item.categoryFolder || category,
                    })
                  }
                  className="ds-btn-secondary !px-2 !py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <FolderSync className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ändra koppling / Flytta</span>
                </IconActionButton>
              )}
            </div>
          </div>
        ))}
      </div>

      {reassignTarget && (
        <ReassignLinkedFileModal
          target={reassignTarget}
          properties={properties}
          onClose={() => setReassignTarget(null)}
          onChanged={async (msg) => {
            setNotice(msg);
            await loadLinked();
          }}
        />
      )}

      <UniversalDocumentPreviewModal
        document={
          previewItem
            ? {
                title: previewItem.title,
                fileName: previewItem.fileName,
                mimeType: previewItem.mimeType,
                subtitle: `Version ${previewItem.version}`,
                url: previewItem.url,
              }
            : null
        }
        onClose={() => setPreviewItem(null)}
      />
    </div>
  );
};
