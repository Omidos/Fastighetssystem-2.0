import { IconActionButton } from './IconActionButton';
import React, { useRef, useState } from 'react';
import { FolderOpen, Link2, Link2Off } from 'lucide-react';
import { readDatabasePreview, type DatabasePreview } from '../utils/databasePreview.ts';

export function DisconnectedDatabaseView({ mode, onReconnect }: {
  mode: 'empty' | 'test';
  onReconnect: () => void;
}) {
  const [preview, setPreview] = useState<(DatabasePreview & { file: string }) | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function open(file: File) {
    setLoading(true);
    setError('');
    setPreview(null);
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Välj en testfil under 25 MB.');
      setPreview({ ...readDatabasePreview(await file.text()), file: file.name });
    } catch (e) {
      setError(e instanceof Error && !(e instanceof SyntaxError) ? e.message : 'Filen är inte giltig JSON.');
    } finally { setLoading(false); }
  }

  return (
    <main className="ds-shell min-h-screen p-4 sm:p-8">
      <section className="ds-card max-w-3xl mx-auto p-5 space-y-4">
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Link2Off className="w-5 h-5" aria-hidden="true" /> Frånkopplad
        </h1>
        <p style={{ color: 'var(--ds-muted)' }}>
          {mode === 'test' ? 'Välj en testfil att visa lokalt.' : 'Ingen arbetsdata visas.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ds-btn-secondary inline-flex items-center gap-2"
            disabled={loading} onClick={() => inputRef.current?.click()}>
            <FolderOpen className="w-4 h-4" aria-hidden="true" /> {loading ? 'Läser fil…' : 'Öppna test-JSON'}
          </button>
          <button type="button" className="ds-btn-secondary inline-flex items-center gap-2" onClick={onReconnect}>
            <Link2 className="w-4 h-4" aria-hidden="true" /> Återanslut arbetsfil
          </button>
          {preview && <IconActionButton action="close" type="button" className="ds-btn-secondary" onClick={() => setPreview(null)}>Stäng testfil</IconActionButton>}
        </div>
        <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void open(file);
        }} />
        {error && <p role="alert">{error}</p>}
        {preview && (
          <section aria-label="Lokal förhandsvisning" className="border-t pt-4 space-y-2" style={{ borderColor: 'var(--ds-border-soft)' }}>
            <h2 className="font-semibold break-all">{preview.file}</h2>
            <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>Läsläge · {preview.count} lokaler{preview.count > 30 ? ' · visar de första 30' : ''}</p>
            {preview.rows.length > 0 && (
              <div className="overflow-auto">
                <table className="w-full text-sm text-left">
                  <thead><tr><th scope="col">Objekt</th><th scope="col">Lokal</th><th scope="col">Adress</th></tr></thead>
                  <tbody>{preview.rows.map((row, i) => <tr key={i}>
                    <td>{row.objectNo || '–'}</td><td>{row.name || '–'}</td><td>{row.address || '–'}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
