import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  FolderSync,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../services/api.ts';
import type { Property } from '../types/index.ts';
import { blobToBase64, formatBytes, listAllDocFiles } from '../utils/docFiles.ts';
import { ReassignLinkedFileModal, type ReassignLinkedFileTarget } from './ReassignLinkedFileModal.tsx';

interface FolderItem {
  name: string;
  relativePath: string;
  fileCount: number;
  diskFileCount: number;
  isDefault: boolean;
}

interface AttachmentRecord {
  fileId: string;
  relativePath: string;
  folder: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  entityType: string;
  entityId: string;
  linkMode?: 'managed' | 'linked';
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

interface OrphanItem {
  kind: 'unlinked' | 'missing_on_disk' | 'unindexed_on_disk';
  fileId?: string;
  folder: string;
  relativePath: string;
  fileName: string;
  sizeBytes: number;
  entityType?: string;
  entityId?: string;
  linkMode?: 'managed' | 'linked';
  reason: string;
}

const ORPHAN_LABELS: Record<OrphanItem['kind'], string> = {
  unlinked: 'Okopplad post',
  missing_on_disk: 'Saknas på disk',
  unindexed_on_disk: 'Oregistrerad fil på disk',
};

interface AttachmentRegistryPanelProps {
  properties?: Property[];
}

export const AttachmentRegistryPanel: React.FC<AttachmentRegistryPanelProps> = ({ properties = [] }) => {
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dbConnected, setDbConnected] = useState(true);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [records, setRecords] = useState<AttachmentRecord[]>([]);
  const [orphans, setOrphans] = useState<OrphanItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<string>('all');
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<FolderItem | null>(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState('ovrigt');
  const [reassignTarget, setReassignTarget] = useState<ReassignLinkedFileTarget | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getAttachmentsOverview();
      setDbConnected(Boolean(data.dbConnected));
      setFolders(data.folders || []);
      setRecords(data.records || []);
      setOrphans(data.orphans || []);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte läsa bilageregistret.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.createAttachmentFolder(newFolderName.trim());
      setNewFolderName('');
      setNotice({ kind: 'ok', text: 'Ny bilagemapp skapad under data/attachments/.' });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte skapa mapp.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRenameFolder = async (oldName: string) => {
    if (!renameValue.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.renameAttachmentFolder(oldName, renameValue.trim());
      setRenamingFolder(null);
      setRenameValue('');
      setNotice({
        kind: 'ok',
        text: `Bytte namn på mappen till "${renameValue.trim()}" och uppdaterade ${res.updatedRecords} sökvägar i fastighet.db.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte byta namn på mappen.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFolder = async (folder: FolderItem, moveTo?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.deleteAttachmentFolder(folder.name, moveTo);
      setDeleteTarget(null);
      setNotice({
        kind: 'ok',
        text: res.movedFiles > 0
          ? `Flyttade ${res.movedFiles} fil(er) till "${moveTo}" och tog bort mappen "${folder.name}".`
          : `Tog bort den tomma mappen "${folder.name}".`,
      });
      if (activeFolder === folder.name) setActiveFolder('all');
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte ta bort mappen.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMoveRecord = async (fileId: string, targetFolder: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await api.moveAttachmentFolder(fileId, targetFolder);
      setNotice({ kind: 'ok', text: `Flyttade bilagan till data/attachments/${targetFolder}/.` });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte flytta bilagan.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMigrateIndexedDb = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const items = await listAllDocFiles();
      if (items.length === 0) {
        setNotice({ kind: 'ok', text: 'Inga gamla IndexedDB-bilagor (indexeddb:fil-...) hittades i denna webbläsarprofil.' });
        return;
      }
      let migrated = 0;
      for (const item of items) {
        const base64 = await blobToBase64(item.blob);
        const ext = item.blob.type.includes('pdf')
          ? '.pdf'
          : item.blob.type.includes('png')
            ? '.png'
            : item.blob.type.includes('jpeg')
              ? '.jpg'
              : '.bin';
        const folder = item.blob.type.startsWith('image/') ? 'bilder' : 'dokumentation';
        await api.storeAttachmentOnDisk({
          fileId: item.fileId,
          folder,
          fileName: `${item.fileId}${ext}`,
          mimeType: item.blob.type || 'application/octet-stream',
          base64,
        });
        migrated += 1;
      }
      setNotice({
        kind: 'ok',
        text: `Migrerade ${migrated} bilaga/bilagor från webbläsarens IndexedDB till data/attachments/ och registrerade dem i fastighet.db.`,
      });
      await loadOverview();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Migrering från IndexedDB misslyckades.' });
    } finally {
      setBusy(false);
    }
  };

  const visibleRecords = activeFolder === 'all' ? records : records.filter((r) => r.folder === activeFolder);

  if (!dbConnected) {
    return (
      <div className="ds-card p-6 text-center text-xs text-[var(--ds-muted)]">
        Ingen databas ansluten (tomt läge). Koppla databasen för att hantera bilagemappar och register.
      </div>
    );
  }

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
          <IconActionButton action="close" type="button" onClick={() => setNotice(null)} title="Stäng meddelande" aria-label="Stäng meddelande" className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </IconActionButton>
        </div>
      )}

      {/* Folder Management */}
      <section className="ds-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ds-ink-strong)]">Bilagemappar (data/attachments/)</h2>
            <p className="text-xs text-[var(--ds-muted)]">
              Portabla, gemena mappnamn bredvid fastighet.db. Namnbyte uppdaterar relativa sökvägar i fastighet.db automatiskt.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleMigrateIndexedDb()}
              className="ds-btn-secondary !px-2.5 !py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>Migrera IndexedDB-bilagor</span>
            </button>
            <IconActionButton action="refresh"
              type="button"
              disabled={loading}
              onClick={() => void loadOverview()}
              title="Uppdatera mappar och bilageregister"
              aria-label="Uppdatera mappar och bilageregister"
              className="ds-btn-secondary !px-2 !py-1.5 text-xs inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </IconActionButton>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateFolder(e)} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Ny mapp (t.ex. besiktning)"
            className="ds-input text-xs !py-1.5 w-56"
          />
          <button
            type="submit"
            disabled={busy || !newFolderName.trim()}
            className="ds-btn-primary !px-3 !py-1.5 text-xs inline-flex items-center gap-1.5"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Lägg till mapp</span>
          </button>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {folders.map((f) => (
            <div
              key={f.name}
              className="p-2.5 rounded-lg border border-[var(--ds-border)] flex items-center justify-between gap-2 text-xs"
              style={
                activeFolder === f.name
                  ? { backgroundColor: 'var(--ds-accent-soft)', borderColor: 'var(--ds-accent-border)' }
                  : undefined
              }
            >
              {renamingFolder === f.name ? (
                <div className="flex items-center gap-1 flex-1 min-w-0">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="ds-input text-xs !py-0.5 !px-1.5 flex-1 min-w-0"
                    autoFocus
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRenameFolder(f.name)}
                    className="ds-btn-primary !px-2 !py-0.5 text-[11px]"
                  >
                    Spara
                  </button>
                  <IconActionButton action="close"
                    type="button"
                    onClick={() => setRenamingFolder(null)}
                    title="Avbryt namnbyte"
                    aria-label="Avbryt namnbyte"
                    className="ds-btn-secondary !px-1.5 !py-0.5 text-[11px]"
                  >
                    <X className="w-3 h-3" />
                  </IconActionButton>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveFolder((prev) => (prev === f.name ? 'all' : f.name))}
                    className="flex items-center gap-2 min-w-0 text-left cursor-pointer flex-1"
                  >
                    <FolderOpen className="w-4 h-4 shrink-0 text-[var(--ds-accent)]" />
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ds-ink-strong)] truncate">{f.name}</div>
                      <div className="text-[11px] text-[var(--ds-muted)] font-mono truncate">
                        {f.relativePath} · {f.diskFileCount} filer
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <IconActionButton action="edit"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRenamingFolder(f.name);
                        setRenameValue(f.name);
                      }}
                      title={`Byt namn på mappen ${f.name}`}
                      aria-label={`Byt namn på mappen ${f.name}`}
                      className="p-1 rounded hover:bg-[var(--ds-surface-soft)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </IconActionButton>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (f.diskFileCount === 0) {
                          void handleDeleteFolder(f);
                        } else {
                          const alt = folders.find((x) => x.name !== f.name)?.name || 'ovrigt';
                          setMoveTargetFolder(alt);
                          setDeleteTarget(f);
                        }
                      }}
                      title={`Ta bort mappen ${f.name}`}
                      aria-label={`Ta bort mappen ${f.name}`}
                      className="p-1 rounded hover:bg-[var(--ds-surface-soft)] text-[var(--ds-danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        {deleteTarget && (
          <div className="p-3 rounded-lg border border-[var(--ds-danger)] bg-[var(--ds-surface-soft)] text-xs space-y-2">
            <p className="font-semibold text-[var(--ds-ink-strong)]">
              Mappen "{deleteTarget.name}" innehåller {deleteTarget.diskFileCount} fil(er). Välj vilken mapp filerna ska flyttas till innan borttagning:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={moveTargetFolder}
                onChange={(e) => setMoveTargetFolder(e.target.value)}
                className="ds-input text-xs !py-1"
              >
                {folders
                  .filter((x) => x.name !== deleteTarget.name)
                  .map((x) => (
                    <option key={x.name} value={x.name}>
                      data/attachments/{x.name}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteFolder(deleteTarget, moveTargetFolder)}
                className="ds-btn-primary text-xs !py-1"
              >
                Flytta filer & ta bort mapp
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="ds-btn-secondary text-xs !py-1"
              >
                Avbryt
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Orphan Review Panel */}
      <section className="ds-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)] flex items-center gap-1.5">
            <AlertTriangle className={`w-4 h-4 ${orphans.length ? 'text-[var(--ds-danger)]' : 'text-[var(--ds-ok)]'}`} />
            <span>Granskning av föräldralösa / avvikande filer ({orphans.length})</span>
          </h3>
        </div>
        {orphans.length === 0 ? (
          <p className="text-xs text-[var(--ds-muted)]">
            Inga okopplade poster, saknade filer eller oregistrerade filer hittades under data/attachments/.
          </p>
        ) : (
          <div className="overflow-x-auto border border-[var(--ds-border)] rounded-lg">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-soft)]">
                  <th className="px-2.5 py-2">Typ</th>
                  <th className="px-2.5 py-2">Relativ sökväg</th>
                  <th className="px-2.5 py-2">Orsak</th>
                  <th className="px-2.5 py-2">Åtgärd</th>
                </tr>
              </thead>
              <tbody>
                {orphans.map((o, idx) => (
                  <tr key={`${o.kind}-${o.fileId || o.relativePath}-${idx}`} className="border-b border-[var(--ds-border)]">
                    <td className="px-2.5 py-1.5 font-medium whitespace-nowrap text-[var(--ds-danger)]">
                      {ORPHAN_LABELS[o.kind]}
                    </td>
                    <td className="px-2.5 py-1.5 font-mono text-[11px]">{o.relativePath}</td>
                    <td className="px-2.5 py-1.5 text-[var(--ds-muted)]">{o.reason}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {o.kind === 'unindexed_on_disk' && (
                          <IconActionButton action="add"
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              void (async () => {
                                setBusy(true);
                                try {
                                  await api.registerUnindexedAttachment(o.relativePath);
                                  setNotice({ kind: 'ok', text: `Registrerade ${o.fileName} i fastighet.db.` });
                                  await loadOverview();
                                } catch (err) {
                                  setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte registrera filen.' });
                                } finally {
                                  setBusy(false);
                                }
                              })();
                            }}
                            className="ds-btn-secondary !px-2 !py-0.5 text-[11px]"
                          >
                            Registrera i DB
                          </IconActionButton>
                        )}
                        <IconActionButton action="delete"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            void (async () => {
                              setBusy(true);
                              try {
                                await api.deleteAttachmentOrphan({
                                  fileId: o.fileId,
                                  relativePath: o.relativePath,
                                  deleteFileOnDisk: o.kind !== 'missing_on_disk' && o.linkMode !== 'linked',
                                });
                                setNotice({
                                  kind: 'ok',
                                  text: o.linkMode === 'linked'
                                    ? `Tog bort kopplingen för ${o.fileName}. Källfilen på disk lämnades orörd.`
                                    : `Tog bort avvikande post/fil: ${o.fileName}.`,
                                });
                                await loadOverview();
                              } catch (err) {
                                setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte ta bort.' });
                              } finally {
                                setBusy(false);
                              }
                            })();
                          }}
                          className="ds-btn-secondary !px-2 !py-0.5 text-[11px] text-[var(--ds-danger)]"
                        >
                          {o.linkMode === 'linked' ? 'Ta bort koppling' : 'Ta bort'}
                        </IconActionButton>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Attachment Registry Table */}
      <section className="ds-card p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
            Bilageregister i fastighet.db ({visibleRecords.length}{activeFolder !== 'all' ? ` i ${activeFolder}` : ''})
          </h3>
          {activeFolder !== 'all' && (
            <button type="button" onClick={() => setActiveFolder('all')} className="ds-btn-secondary !px-2 !py-1 text-xs">
              Visa alla mappar
            </button>
          )}
        </div>
        {visibleRecords.length === 0 ? (
          <p className="text-xs text-[var(--ds-muted)]">Inga registrerade bilagor i denna vy ännu.</p>
        ) : (
          <div className="overflow-x-auto border border-[var(--ds-border)] rounded-lg">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-soft)]">
                  <th className="px-2.5 py-2">Fil</th>
                  <th className="px-2.5 py-2">Mapp & relativ sökväg</th>
                  <th className="px-2.5 py-2">Koppling</th>
                  <th className="px-2.5 py-2">Storlek</th>
                  <th className="px-2.5 py-2">Åtgärd</th>
                </tr>
              </thead>
              <tbody>
                {visibleRecords.map((r) => {
                  const matchedProp = r.entityType === 'property'
                    ? properties.find((p) => p.id === r.entityId)
                    : undefined;
                  return (
                    <tr key={r.fileId} className="border-b border-[var(--ds-border)]">
                      <td className="px-2.5 py-1.5 font-medium text-[var(--ds-ink-strong)]">
                        <div className="flex items-center gap-1.5">
                          <span>{r.fileName}</span>
                          {r.linkMode === 'linked' && (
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
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-[11px] text-[var(--ds-muted)]">{r.relativePath}</td>
                      <td className="px-2.5 py-1.5 text-[11px]">
                        {matchedProp ? (
                          <span>
                            {matchedProp.objectNo ? `${matchedProp.objectNo} · ` : ''}
                            {matchedProp.name}
                          </span>
                        ) : r.entityType && r.entityId ? (
                          `${r.entityType}: ${r.entityId}`
                        ) : (
                          <span className="text-[var(--ds-danger)]">Okopplad</span>
                        )}
                      </td>
                      <td className="px-2.5 py-1.5 tabular-nums text-[11px]">{formatBytes(r.sizeBytes)}</td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <IconActionButton action="move"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setReassignTarget({
                                fileId: r.fileId,
                                fileName: r.fileName,
                                relativePath: r.relativePath,
                                linkMode: r.linkMode || 'managed',
                                currentPropertyId: r.entityType === 'property' ? r.entityId : '',
                                currentCategory: r.folder,
                              })
                            }
                            className="ds-btn-secondary !px-2 !py-0.5 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FolderSync className="w-3 h-3" aria-hidden="true" />
                            <span>Ändra koppling / Flytta</span>
                          </IconActionButton>
                          {r.linkMode !== 'linked' && (
                            <select
                              value={r.folder}
                              disabled={busy}
                              aria-label={`Flytta ${r.fileName} till annan mapp`}
                              title={`Flytta ${r.fileName} till annan mapp`}
                              onChange={(e) => void handleMoveRecord(r.fileId, e.target.value)}
                              className="ds-input text-[11px] !py-0.5 !px-1.5 cursor-pointer"
                            >
                              {folders.map((f) => (
                                <option key={f.name} value={f.name}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <a
                            href={`/api/attachments/files/${encodeURIComponent(r.fileId)}`}
                            target="_blank"
                            rel="noreferrer"
                            title={`Öppna ${r.fileName}`}
                            aria-label={`Öppna ${r.fileName}`}
                            className="ds-btn-secondary !px-1.5 !py-0.5 inline-flex items-center"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {reassignTarget && (
        <ReassignLinkedFileModal
          target={reassignTarget}
          properties={properties}
          onClose={() => setReassignTarget(null)}
          onChanged={async (msg) => {
            setNotice({ kind: 'ok', text: msg });
            await loadOverview();
          }}
        />
      )}
    </div>
  );
};
