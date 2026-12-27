import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Archive, Download, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import { api } from '../services/api.ts';
import { ArchiveConfirmModal } from './ArchiveConfirmModal.tsx';
import type { Occupancy, Property } from '../types/index.ts';

interface ArchiveExportPayload {
  format: 'fastighetssystem-archive-export';
  version: 1;
  exportedAt: string;
  properties: Partial<Property>[];
  occupancies: Partial<Occupancy>[];
}

function downloadJsonFile(filename: string, payload: ArchiveExportPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ArchiveToolView({ onDataChanged }: { onDataChanged?: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getAdminArchive>> | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [purgeOpen, setPurgeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = async () => {
    try {
      setData(await api.getAdminArchive());
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Kunde inte läsa arkivet.');
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const rows = [
    ...(data?.properties || []).map((r) => ({ ...r, kind: 'Fastighet' as const, key: 'p:' + r.id })),
    ...(data?.occupancies || []).map((r) => ({ ...r, kind: 'Verksamhet' as const, key: 'o:' + r.id, objectNo: undefined })),
  ];
  const visible = rows.filter((r) =>
    [r.name, r.address, r.objectNo, r.kind].join(' ').toLocaleLowerCase('sv').includes(query.toLocaleLowerCase('sv'))
  );
  const checkbox = (key: string, checked: boolean) =>
    setSelected((prev) => (checked ? [...new Set([...prev, key])] : prev.filter((x) => x !== key)));
  const purgeBlocked = Boolean(data?.syncEnabled && data?.syncReady === false);

  const buildArchiveExport = async (): Promise<ArchiveExportPayload> => {
    const propIds = new Set((data?.properties || []).map((p) => p.id));
    const occIds = new Set((data?.occupancies || []).map((o) => o.id));
    let fullProps: Partial<Property>[] = data?.properties || [];
    let fullOccs: Partial<Occupancy>[] = data?.occupancies || [];
    try {
      const [allProps, allOccs] = await Promise.all([api.getProperties(), api.getOccupancies()]);
      const matchedProps = allProps.filter((p) => p.archived || propIds.has(p.id));
      const matchedOccs = allOccs.filter((o) => o.archived || occIds.has(o.id));
      if (matchedProps.length > 0) fullProps = matchedProps;
      if (matchedOccs.length > 0) fullOccs = matchedOccs;
    } catch {
      // Fall back to summary rows from getAdminArchive
    }
    return {
      format: 'fastighetssystem-archive-export',
      version: 1,
      exportedAt: new Date().toISOString(),
      properties: fullProps,
      occupancies: fullOccs,
    };
  };

  const handleSaveArchiveFileOnly = async () => {
    setBusy(true);
    try {
      const payload = await buildArchiveExport();
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadJsonFile(`fastighetssystem-arkiv-${dateStr}.json`, payload);
      setNotice(
        `Sparade ${payload.properties.length} fastigheter och ${payload.occupancies.length} verksamheter som extern arkivfil (inget raderades).`
      );
      setPurgeOpen(false);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Kunde inte spara arkivfilen.');
    } finally {
      setBusy(false);
    }
  };

  const handlePurgeAll = async (saveFirst: boolean) => {
    if (!data) return;
    setBusy(true);
    try {
      let exportedMsg = '';
      if (saveFirst) {
        const payload = await buildArchiveExport();
        const dateStr = new Date().toISOString().slice(0, 10);
        downloadJsonFile(`fastighetssystem-arkiv-${dateStr}.json`, payload);
        exportedMsg = ' Arkivfil sparades först utanför systemet.';
      }
      const allPropIds = (data.properties || []).map((p) => p.id);
      const allOccIds = (data.occupancies || []).map((o) => o.id);
      const result = await api.adminArchiveAction('purge', allPropIds, allOccIds);
      if (result.warning) {
        setNotice(`${result.warning}${exportedMsg}`);
      } else if (result.syncedToTeam) {
        setNotice(`${result.count} arkiverade poster raderade permanent och publicerade till Team-Synk.${exportedMsg}`);
      } else {
        setNotice(`${result.count} arkiverade poster raderade permanent.${exportedMsg}`);
      }
      setSelected([]);
      setPurgeOpen(false);
      await refresh();
      onDataChanged?.();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Purge misslyckades.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportArchiveFile = async (file: File) => {
    setBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<ArchiveExportPayload>;
      if (parsed.format !== 'fastighetssystem-archive-export' || !Array.isArray(parsed.properties)) {
        throw new Error('Filen är inte en giltig arkivfil från Fastighetssystem.');
      }

      const existingProps = await api.getProperties();
      const existingPropById = new Map(existingProps.map((p) => [p.id, p]));
      const idMap = new Map<string, string>();
      let importedProps = 0;
      let importedOccs = 0;

      for (const raw of parsed.properties) {
        const oldId = raw.id;
        if (oldId && existingPropById.has(oldId)) {
          await api.updateProperty(oldId, { archived: false, archivedAt: undefined });
          idMap.set(oldId, oldId);
          importedProps++;
        } else {
          const { id: _id, createdAt: _c, updatedAt: _u, archived: _a, archivedAt: _aa, ...rest } = raw as Property;
          const created = await api.createProperty({
            ...rest,
            name: rest.name || 'Importerad fastighet',
            address: rest.address || '',
            municipality: rest.municipality || '',
            archived: false,
          } as Omit<Property, 'id' | 'createdAt' | 'updatedAt'>);
          if (oldId) idMap.set(oldId, created.id);
          importedProps++;
        }
      }

      const existingOccs = await api.getOccupancies();
      const existingOccById = new Map(existingOccs.map((o) => [o.id, o]));
      for (const raw of parsed.occupancies || []) {
        const oldId = raw.id;
        if (oldId && existingOccById.has(oldId)) {
          await api.updateOccupancy(oldId, { archived: false, archivedAt: undefined });
          importedOccs++;
        } else {
          const { id: _id, archived: _a, archivedAt: _aa, ...rest } = raw as Occupancy;
          const mappedPropertyId = (rest.propertyId && idMap.get(rest.propertyId)) || rest.propertyId || '';
          await api.createOccupancy({
            ...rest,
            name: rest.name || 'Importerad verksamhet',
            propertyId: mappedPropertyId,
            archived: false,
          } as Omit<Occupancy, 'id'>);
          importedOccs++;
        }
      }

      setNotice(`Importerade ${importedProps} fastigheter och ${importedOccs} verksamheter från arkivfilen.`);
      await refresh();
      onDataChanged?.();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Kunde inte importera arkivfilen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ds-card p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <Archive className="w-4 h-4" aria-hidden="true" />
            <span>Arkiv &amp; Purge ({rows.length})</span>
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            Inget raderas på vanliga sidor — poster arkiveras hit. Endast administratör kan köra Purge eller återimportera en sparad arkivfil.
          </p>
        </div>
        <input
          className="ds-input text-xs"
          placeholder="Sök i arkivet"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="ds-btn-secondary text-xs cursor-pointer" onClick={() => setSelected(rows.map((r) => r.key))}>
          Markera hela arkivet
        </button>
        <button type="button" className="ds-btn-secondary text-xs cursor-pointer" onClick={() => setSelected([])}>
          Avmarkera alla
        </button>
        <IconActionButton
          action="reset"
          type="button"
          className="ds-btn-secondary text-xs inline-flex items-center gap-1 cursor-pointer"
          disabled={!selected.length || busy}
          onClick={() => setRestoreOpen(true)}
        >
          <RotateCcw className="w-4 h-4" />
          Återställ valda ({selected.length})
        </IconActionButton>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleImportArchiveFile(file);
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => importInputRef.current?.click()}
            className="ds-btn-secondary text-xs inline-flex items-center gap-1.5 px-3 py-1.5 cursor-pointer"
            title="Importera en tidigare sparad arkivfil (.json) tillbaka till systemet"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Importera arkivfil</span>
          </button>
          <button
            type="button"
            disabled={rows.length === 0 || purgeBlocked || busy}
            onClick={() => setPurgeOpen(true)}
            className="ds-btn-danger text-xs inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold cursor-pointer"
            title="Radera alla arkiverade poster permanent (med val att spara som extern fil först)"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Purge</span>
          </button>
        </div>
      </div>

      {data?.syncEnabled && (
        <p className="text-xs text-[var(--ds-muted)]">
          {purgeBlocked
            ? data.syncBlockReason || 'Permanent rensning väntar tills Team-Synk är ansluten utan konflikter.'
            : 'Team-Synk är aktiv: Purge synkar först in kollegors ändringar, tar lokal säkerhetskopia och publicerar ett nytt nuläge automatiskt.'}
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs font-medium">
          {notice}
        </p>
      )}

      <div className="overflow-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-[var(--ds-border)]">
              <th className="p-2">
                <input
                  type="checkbox"
                  aria-label="Markera synliga"
                  checked={visible.length > 0 && visible.every((r) => selected.includes(r.key))}
                  onChange={(e) => {
                    const keys = visible.map((r) => r.key);
                    setSelected((prev) => (e.target.checked ? [...new Set([...prev, ...keys])] : prev.filter((x) => !keys.includes(x))));
                  }}
                />
              </th>
              <th>Typ</th>
              <th>Obj.nr</th>
              <th>Benämning</th>
              <th>Adress</th>
              <th>Arkiverad</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.key} className="border-b border-[var(--ds-border-soft)]">
                <td className="p-2">
                  <input
                    type="checkbox"
                    aria-label={'Markera ' + r.name}
                    checked={selected.includes(r.key)}
                    onChange={(e) => checkbox(r.key, e.target.checked)}
                  />
                </td>
                <td>{r.kind}</td>
                <td>{r.objectNo || '–'}</td>
                <td>{r.name}</td>
                <td>{r.address}</td>
                <td>{r.archivedAt?.slice(0, 10) || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && visible.length === 0 && <p className="text-xs p-3">Inga arkiverade poster.</p>}
      </div>

      <ArchiveConfirmModal
        isOpen={restoreOpen}
        title="Återställ från arkiv"
        description={<>{selected.length} valda poster blir aktiva igen.</>}
        confirmLabel="Återställ"
        requireKeyword
        keyword="ÅTERSTÄLL"
        onClose={() => setRestoreOpen(false)}
        onConfirm={async () => {
          try {
            const result = await api.adminArchiveAction(
              'restore',
              selected.filter((k) => k.startsWith('p:')).map((k) => k.slice(2)),
              selected.filter((k) => k.startsWith('o:')).map((k) => k.slice(2))
            );
            setNotice(result.warning || `${result.count} poster återställda.`);
            setSelected([]);
            await refresh();
            onDataChanged?.();
          } catch (e) {
            setNotice(e instanceof Error ? e.message : 'Återställningen misslyckades.');
          }
        }}
      />

      {/* Purge-dialog: radera alla arkiverade eller spara först som extern arkivfil */}
      {purgeOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          style={{ zIndex: 130 }}
          onClick={() => {
            if (!busy) setPurgeOpen(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ds-purge-dialog-title"
            aria-describedby="ds-purge-dialog-desc"
            data-ds-window-enhanced="1"
            onClick={(e) => e.stopPropagation()}
            className="ds-modal-panel ds-view-enter w-full max-w-lg p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className="aspect-square w-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="ds-purge-dialog-title"
                    className="text-sm font-bold leading-snug"
                    style={{ color: 'var(--ds-ink-strong)' }}
                  >
                    Purge — alla arkiverade poster kommer att raderas
                  </h3>
                  <p
                    id="ds-purge-dialog-desc"
                    className="text-xs leading-relaxed mt-1"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Alla <strong>{rows.length}</strong> arkiverade poster ({data?.properties.length || 0} fastigheter och{' '}
                    {data?.occupancies.length || 0} verksamheter) kommer att raderas permanent ur systemet.
                    Vill du radera direkt, eller först spara dem som en ny fil utanför systemet? Den sparade filen kan
                    importeras igen om du ångrar dig.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setPurgeOpen(false)}
                className="ds-modal-win-btn ds-modal-win-close shrink-0 cursor-pointer"
                title="Stäng"
                aria-label="Stäng"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div
              className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <button
                type="button"
                disabled={busy}
                onClick={() => setPurgeOpen(false)}
                className="ds-btn-secondary px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Avbryt
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveArchiveFileOnly()}
                className="ds-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Spara som ny fil</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePurgeAll(true)}
                className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Spara som fil &amp; Purge</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePurgeAll(false)}
                className="ds-btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Radera alla</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
