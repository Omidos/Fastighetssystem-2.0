import { getPrimaryAttachmentUrl } from './attachmentUtils.ts';
import { loadDocFile } from './docFiles.ts';

export const ORIGINAL_DOCUMENT_MISSING = 'Originalfilen är inte tillgänglig. Be en användare med redigeringsbehörighet att koppla rätt fil igen.';

export function originalDocumentUrl(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value || value.startsWith('#') || /[\u0000-\u0020\\]/.test(value)) return;
  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase();
  if (scheme === 'data') return /^data:(?:application\/pdf|image\/(?:png|jpeg|gif|webp));base64,/i.test(value) ? value : undefined;
  if (scheme && scheme !== 'https' && scheme !== 'http') return;
  if (value.startsWith('//')) return;
  return getPrimaryAttachmentUrl(value);
}

export function projectLocalFileId(fileUrl?: string): string | undefined {
  return fileUrl?.match(/^indexeddb:(fil-[a-z0-9]+)$/i)?.[1];
}

export async function readOriginalDocument(
  source: { fileId?: string; link?: string },
  loadLocal: typeof loadDocFile = loadDocFile,
  fetchOriginal: typeof fetch = fetch
): Promise<Blob> {
  try {
    if (source.fileId) {
      try {
        const res = await fetchOriginal(`/api/attachments/files/${encodeURIComponent(source.fileId)}`);
        const type = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && !/text\/html|application\/xhtml\+xml/.test(type)) {
          const diskBlob = await res.blob();
          if (diskBlob.size) return diskBlob;
        }
      } catch {
        // Fallback to local IndexedDB copy below if not yet migrated to disk.
      }
      const file = await loadLocal(source.fileId);
      if (file?.size) return file;
    } else {
      const url = originalDocumentUrl(source.link);
      if (url) {
        const response = await fetchOriginal(url);
        const type = (response.headers.get('content-type') || '').toLowerCase();
        if (response.ok && !/text\/html|application\/xhtml\+xml/.test(type)) {
          const file = await response.blob();
          if (file.size) return file;
        }
      }
    }
  } catch {
    // Surface the missing original without substituting a preview or a different URL.
  }
  throw new Error(ORIGINAL_DOCUMENT_MISSING);
}

export function downloadOriginalDocument(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
