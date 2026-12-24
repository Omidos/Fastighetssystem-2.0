import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState } from 'react';
import { api } from '../services/api.ts';
import { ArrowLeft, Building2, CheckCircle2, Clock, Loader2, MapPin, Phone, Wrench } from 'lucide-react';

interface SupplierReportPortalProps {
  token: string;
  onExit?: () => void;
  onUpdated?: () => void;
}

export const SupplierReportPortal: React.FC<SupplierReportPortalProps> = ({
  token,
  onExit,
  onUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.getSupplierPortal>> | null>(null);
  const [action, setAction] = useState<'Påbörjat' | 'Klart'>('Klart');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getSupplierPortal(token)
      .then((res) => {
        setInfo(res);
        if (res.action === 'Påbörjat' || res.action === 'Klart') {
          setAction(res.action);
        }
        if (res.supplierNote) setNote(res.supplierNote);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Ogiltig leverantörslänk'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await api.submitSupplierPortal(token, action, note.trim());
      setSubmittedMsg(`Återrapportering "${action}" har registrerats.`);
      const refreshed = await api.getSupplierPortal(token);
      setInfo(refreshed);
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte skicka rapport');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen py-8 px-4"
      style={{ backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)' }}
    >
      <div className="max-w-xl mx-auto space-y-4">
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Tillbaka</span>
          </button>
        )}

        <div className="ds-card p-6 space-y-5">
          <div
            className="flex items-center gap-3 pb-4"
            style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
          >
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }}
            >
              <Wrench className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ds-accent)' }}
              >
                Leverantörsrapportering
              </p>
              <h1 className="text-lg font-bold break-words" style={{ color: 'var(--ds-ink-strong)' }}>
                {info ? `${info.caseNo} · ${info.title}` : 'Arbetsorder för leverantör'}
              </h1>
            </div>
          </div>

          {loading ? (
            <div
              className="py-10 flex items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--ds-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--ds-accent)' }} />
              <span>Hämtar arbetsorder...</span>
            </div>
          ) : error && !info ? (
            <div
              className="p-4 rounded-lg text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))',
                border: '1px solid color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                color: 'var(--ds-danger)',
              }}
            >
              {error}
            </div>
          ) : info ? (
            <>
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl text-xs"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                <div className="space-y-1">
                  <p className="flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                    <Building2 className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                    <span>Lokal</span>
                  </p>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    {info.propertyName}
                  </p>
                  <p className="flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                    <MapPin className="w-3 h-3 shrink-0" />
                    <span>{info.propertyAddress || '–'}</span>
                  </p>
                </div>
                <div className="space-y-1">
                  <p style={{ color: 'var(--ds-muted)' }}>Plats &amp; Kontakt</p>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    {info.room || 'Ej angivet rum'}
                    {info.floor ? ` · Vån ${info.floor}` : ''}
                  </p>
                  <p className="flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                    <Phone className="w-3 h-3 shrink-0" />
                    <span>
                      {info.contactPerson || '–'} {info.contactPhone ? `(${info.contactPhone})` : ''}
                    </span>
                  </p>
                </div>
              </div>

              {info.description && (
                <div className="text-xs space-y-1" style={{ color: 'var(--ds-ink)' }}>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    Felbeskrivning
                  </p>
                  <p className="whitespace-pre-wrap leading-relaxed">{info.description}</p>
                </div>
              )}

              {info.supplierReportedAt && (
                <div
                  className="p-3 rounded-lg text-xs flex items-start gap-2"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))',
                    border: '1px solid color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                    color: 'var(--ds-ink)',
                  }}
                >
                  <CheckCircle2
                    className="w-4 h-4 shrink-0 mt-0.5"
                    style={{ color: 'var(--ds-ok)' }}
                  />
                  <div>
                    <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                      Senaste rapport ({info.action}): {info.supplierReportedAt}
                    </p>
                    {info.supplierNote && <p className="mt-0.5">{info.supplierNote}</p>}
                  </div>
                </div>
              )}

              {submittedMsg && (
                <div
                  className="p-3 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--ds-accent-soft)',
                    border: '1px solid var(--ds-accent-border)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  {submittedMsg}
                </div>
              )}

              <form
                onSubmit={handleSubmit}
                className="space-y-4 pt-3"
                style={{ borderTop: '1px solid var(--ds-border-soft)' }}
              >
                <div>
                  <label
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Återrapportera status
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <IconActionButton action="reminder"
                      type="button"
                      onClick={() => setAction('Påbörjat')}
                      className="px-3 py-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      style={
                        action === 'Påbörjat'
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, var(--ds-surface))',
                              borderColor: 'var(--ds-warn)',
                              color: 'var(--ds-ink-strong)',
                            }
                          : {
                              backgroundColor: 'var(--ds-surface)',
                              borderColor: 'var(--ds-border)',
                              color: 'var(--ds-ink)',
                            }
                      }
                    >
                      <Clock
                        className="w-3.5 h-3.5"
                        style={{ color: action === 'Påbörjat' ? 'var(--ds-warn)' : 'var(--ds-muted)' }}
                      />
                      <span>Påbörjat arbete</span>
                    </IconActionButton>
                    <button
                      type="button"
                      onClick={() => setAction('Klart')}
                      className="px-3 py-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      style={
                        action === 'Klart'
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--ds-ok) 14%, var(--ds-surface))',
                              borderColor: 'var(--ds-ok)',
                              color: 'var(--ds-ink-strong)',
                            }
                          : {
                              backgroundColor: 'var(--ds-surface)',
                              borderColor: 'var(--ds-border)',
                              color: 'var(--ds-ink)',
                            }
                      }
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5"
                        style={{ color: action === 'Klart' ? 'var(--ds-ok)' : 'var(--ds-muted)' }}
                      />
                      <span>Åtgärdat / Klart</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold mb-1"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Åtgärd / kommentar
                  </label>
                  <textarea
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Ex. Bytt låskista och testat dörrstängare..."
                    className="ds-input w-full text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="ds-btn-primary w-full py-2.5 text-xs font-semibold cursor-pointer"
                >
                  {submitting ? 'Skickar rapport...' : 'Skicka återrapportering'}
                </button>
              </form>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
