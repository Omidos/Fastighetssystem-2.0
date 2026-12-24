import { IconActionButton } from './IconActionButton';
import { Building2, Lock } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DetailDialogPanel } from './DetailDialogPanel.tsx';
import { PropertyRegister } from './PropertyRegister.tsx';
import type { Occupancy, Property } from '../types/index.ts';

type LocalRow = { rowVersion?: string };
type LocalProperty = Property & LocalRow;
type LocalOccupancy = Occupancy & LocalRow;
type Conflict = {
  latest: LocalProperty | LocalOccupancy;
  submit: (version: string) => Promise<void>;
  reload: () => void;
};

class LocalConflictError extends Error {
  constructor(message: string, readonly latest: LocalProperty | LocalOccupancy) { super(message); }
}
async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/local-coordinator/' + path, {
    method,
    cache: 'no-store',
    credentials: 'omit',
    headers: {
      'X-Requested-With': 'OmniFASTIGHET',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 409 && result.latest?.rowVersion) {
    throw new LocalConflictError(result.error || 'Posten har ändrats.', result.latest);
  }
  if (!response.ok) throw new Error(result.error || 'Fastighetssystem kunde inte utföra åtgärden.');
  return result as T;
}

const noAction = () => {};
const unavailable = async () => { throw new Error('Logga in för att använda funktionen.'); };
const EMPTY_PROJECTS: never[] = [];
const EMPTY_WORKORDERS: never[] = [];
const EMPTY_INSTALLATIONS: never[] = [];
const EMPTY_KEYS: never[] = [];
const EMPTY_PROP_DOCS: never[] = [];

export function LocalCoordinator({ onAdmin, ready }: { onAdmin: () => void; ready: boolean }) {
  const [properties, setProperties] = useState<LocalProperty[]>([]);
  const [occupancies, setOccupancies] = useState<LocalOccupancy[]>([]);
  const [loading, setLoading] = useState(ready);
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState(0);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolutionError, setResolutionError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [props, occs] = await Promise.all([
        request<LocalProperty[]>('properties'), request<LocalOccupancy[]>('occupancies'),
      ]);
      setProperties(props);
      setOccupancies(occs);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lokalerna kunde inte hämtas.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { if (!ready) return; void refresh(); const timer = window.setInterval(() => void refresh(), 8000); return () => window.clearInterval(timer); }, [ready, refresh]);
  useEffect(() => { if (conflict) dialogRef.current?.focus(); }, [conflict]);

  const setProperty = (row: LocalProperty) => setProperties(old => old.some(p => p.id === row.id)
    ? old.map(p => p.id === row.id ? row : p) : [...old, row]);
  const setOccupancy = (row: LocalOccupancy) => setOccupancies(old => old.some(o => o.id === row.id)
    ? old.map(o => o.id === row.id ? row : o) : [...old, row]);

  async function handleConflict<T extends LocalProperty | LocalOccupancy>(
    send: (version: string) => Promise<T>, initialVersion: string, apply: (row: T) => void,
  ) {
    try {
      apply(await send(initialVersion));
    } catch (error) {
      if (!(error instanceof LocalConflictError)) throw error;
      setResolutionError('');
      setConflict({
        latest: error.latest,
        submit: async version => { apply(await send(version)); setGeneration(v => v + 1); },
        reload: () => { apply(error.latest as T); setGeneration(v => v + 1); },
      });
      // Keep the edit form open when the user cancels the resolution.
      throw new Error('Ändringen är inte sparad. Välj hur konflikten ska hanteras.');
    }
  }

  return <div className="ds-shell min-h-dvh" data-testid="local-coordinator">
    <header className="ds-topbar px-4 flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 min-w-0 text-sm font-semibold">
        <Building2 className="w-5 h-5 shrink-0 text-[var(--ds-accent)]" aria-hidden="true" />
        <span className="truncate">Fastighetssystem · Begränsad fastighetsvy</span>
      </span>
      <button type="button" className="ds-btn-secondary shrink-0" onClick={onAdmin}>
        <Lock className="w-4 h-4" aria-hidden="true" /> Logga in
      </button>
    </header>
    <main className="ds-main-container mx-auto w-full p-4 sm:p-6">
      {!ready ? <div className="ds-card p-4">
        <h1 className="text-xl font-semibold">Fastigheter</h1>
        <p>Öppna Admin för att koppla arbetsdatabasen och aktivera appen.</p>
      </div> : loading ? <p role="status">Hämtar fastigheter…</p> : error ? <div className="ds-card p-4 space-y-3">
        <p role="alert">{error}</p><IconActionButton action="refresh" className="ds-btn-secondary" type="button" onClick={() => void refresh()}>Försök igen</IconActionButton>
      </div> : <PropertyRegister
        key={generation} localCoordinator properties={properties} occupancies={occupancies}
        projects={EMPTY_PROJECTS} workorders={EMPTY_WORKORDERS} installations={EMPTY_INSTALLATIONS} keys={EMPTY_KEYS} propDocs={EMPTY_PROP_DOCS}
        canViewMap={false} canViewCompare={false} canViewEconomy={false} canViewPassage={false}
        onSelectProject={noAction} onSelectWorkOrder={noAction}
        onCreateKey={unavailable} onUpdateKey={unavailable}
        onCreatePropDoc={unavailable} onUpdatePropDoc={unavailable} onArchivePropDoc={unavailable}
        onCreateProperty={async data => { setProperty(await request<LocalProperty>('properties', 'POST', data)); }}
        onUpdateProperty={async (id, updates) => {
          const { expectedVersion = '', ...data } = updates as Partial<Property> & { expectedVersion?: string };
          await handleConflict(version => request<LocalProperty>('properties/' + encodeURIComponent(id), 'PUT',
            { ...data, expectedVersion: version }), expectedVersion, setProperty);
        }}
        onCreateOccupancy={async data => { setOccupancy(await request<LocalOccupancy>('occupancies', 'POST', data)); }}
        onUpdateOccupancy={async (id, updates) => {
          const { expectedVersion = '', ...data } = updates as Partial<Occupancy> & { expectedVersion?: string };
          await handleConflict(version => request<LocalOccupancy>('occupancies/' + encodeURIComponent(id), 'PATCH',
            { ...data, expectedVersion: version }), expectedVersion, setOccupancy);
        }}
      />}
    </main>
    {conflict && createPortal(<div className="ds-modal-backdrop z-[100]" role="dialog" aria-modal="true" aria-labelledby="sqlite-conflict-title">
      <div ref={dialogRef} tabIndex={-1} className="contents"
        onKeyDown={event => {
          if (event.key === 'Escape' && !resolving) { event.stopPropagation(); setConflict(null); }
        }}>
        <DetailDialogPanel className="max-w-lg">
          <div className="ds-detail-dialog-header p-4">
            <h2 id="sqlite-conflict-title" className="text-lg font-semibold">Posten har ändrats</h2>
          </div>
          <div className="ds-detail-dialog-body p-4 space-y-3">
            <p>{conflict.latest.name} har ändrats sedan du öppnade den.
              {conflict.latest.updatedBy ? ` Senast sparad av ${conflict.latest.updatedBy}.` : ''}
              {conflict.latest.updatedAt ? ` ${new Date(conflict.latest.updatedAt).toLocaleString('sv-SE')}.` : ''}
            </p>
            {resolutionError && <p role="alert">{resolutionError}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="ds-btn-secondary" disabled={resolving} onClick={() => { conflict.reload(); setConflict(null); }}>
                Läs in senaste
              </button>
              <button type="button" className="ds-btn-primary" disabled={resolving} onClick={async () => {
                setResolutionError(''); setResolving(true);
                try { await conflict.submit(conflict.latest.rowVersion || ''); setConflict(null); }
                catch (e) {
                  if (e instanceof LocalConflictError) {
                    const latest = e.latest;
                    setConflict(old => old ? {...old, latest, reload: () => {
                      if ('propertyId' in latest) setOccupancy(latest); else setProperty(latest);
                      setGeneration(v => v + 1);
                    }} : null);
                  }
                  setResolutionError(e instanceof Error ? e.message : 'Ändringen kunde inte sparas.');
                } finally { setResolving(false); }
              }}>Skriv över med mina ändringar</button>
              <button type="button" className="ds-btn-secondary" disabled={resolving} onClick={() => setConflict(null)}>Avbryt</button>
            </div>
          </div>
        </DetailDialogPanel>
      </div>
    </div>, document.body)}
  </div>;
}
