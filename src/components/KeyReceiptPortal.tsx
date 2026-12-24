import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState } from 'react';
import { api } from '../services/api.ts';
import { getEmbeddedBlob } from '../utils/omniIndexedDb.ts';
import { sanitizeHttpUrl } from '../utils/propertyFolders.ts';
import { SignaturePad } from './SignaturePad.tsx';
import { ArrowLeft, Building2, CheckCircle2, ExternalLink, Nfc, Loader2, Printer } from 'lucide-react';

interface KeyReceiptPortalProps {
  token: string;
  onExit?: () => void;
  onSigned?: () => void;
}

function formatSignedStamp(iso?: string | null): string {
  if (!iso) return '–';
  if (iso.includes('T') && iso.length >= 16) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso;
}

export const KeyReceiptPortal: React.FC<KeyReceiptPortalProps> = ({
  token,
  onExit,
  onSigned,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof api.getReceiptByToken>> | null>(null);
  const [signedName, setSignedName] = useState('');
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [photoObjectUrl, setPhotoObjectUrl] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setSignatureDataUrl(null);
    setAccepted(false);
    api
      .getReceiptByToken(token)
      .then((res) => {
        setInfo(res);
        setSignedName(res.signedName || res.holderName || '');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Ogiltig kvittenslänk'))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    const blobId = info?.photoReceiptBlobId;
    if (!blobId) {
      setPhotoObjectUrl(null);
      return;
    }
    let active = true;
    let createdUrl: string | null = null;
    void getEmbeddedBlob(blobId)
      .then((entry) => {
        if (!active || !entry) return;
        createdUrl = URL.createObjectURL(entry.blob);
        setPhotoObjectUrl(createdUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [info?.photoReceiptBlobId]);

  const handleSign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signedName.trim() || !accepted) return;
    if (!signatureDataUrl) {
      setError('Rita din namnteckning i signaturrutan innan du kvitterar.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.signReceiptByToken(
        token,
        signedName.trim(),
        signatureDataUrl
      );
      setInfo(updated);
      onSigned?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte signera kvittens');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen py-8 px-4"
      style={{ backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)' }}
    >
      <div className="max-w-lg mx-auto space-y-4">
        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer print:hidden"
            style={{
              backgroundColor: 'var(--ds-surface)',
              color: 'var(--ds-ink)',
              border: '1px solid var(--ds-border)',
            }}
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
              style={{
                backgroundColor: 'var(--ds-accent)',
                color: 'var(--ds-accent-ink)',
              }}
            >
              <Nfc className="w-5 h-5" />
            </div>
            <div>
              <p
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ds-accent)' }}
              >
                Digital taggkvittens
              </p>
              <h1 className="text-lg font-bold" style={{ color: 'var(--ds-ink)' }}>
                {info
                  ? [info.kind, info.keyNumber].filter(Boolean).join(' ') || 'Tagg'
                  : 'Kvittens av tagg'}
              </h1>
            </div>
          </div>

          {loading ? (
            <div
              className="py-10 flex items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--ds-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--ds-accent)' }} />
              <span>Laddar taggkvittens...</span>
            </div>
          ) : error && !info ? (
            <div
              className="p-4 rounded-lg text-xs"
              style={{
                backgroundColor: 'var(--ds-surface-3)',
                border: '1px solid var(--ds-danger)',
                color: 'var(--ds-danger)',
              }}
            >
              {error}
            </div>
          ) : info ? (
            <>
              <div
                className="grid grid-cols-2 gap-3 p-3.5 rounded-xl text-xs"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                <div>
                  <span style={{ color: 'var(--ds-muted)' }} className="block">
                    Lokal
                  </span>
                  <span
                    className="font-semibold flex items-center gap-1 mt-0.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    <Building2
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: 'var(--ds-accent)' }}
                    />
                    <span>{info.propertyName}</span>
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ds-muted)' }} className="block">
                    Behörighetsgrupp
                  </span>
                  <span
                    className="font-semibold block mt-0.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {info.accessGroup || '–'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ds-muted)' }} className="block">
                    Mottagare
                  </span>
                  <span
                    className="font-semibold block mt-0.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {info.holderName || '–'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--ds-muted)' }} className="block">
                    Utlämnad
                  </span>
                  <span
                    className="font-mono font-semibold tabular-nums block mt-0.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {info.issuedDate || '–'}
                  </span>
                </div>
                {info.returnDueAt && (
                  <div className="col-span-2">
                    <span style={{ color: 'var(--ds-muted)' }} className="block">
                      Återlämnas / spärras
                    </span>
                    <span
                      className="font-mono font-semibold tabular-nums block mt-0.5"
                      style={{ color: 'var(--ds-ink)' }}
                    >
                      {info.returnDueAt}
                    </span>
                  </div>
                )}
              </div>

              {error && (
                <div
                  className="p-3 rounded-lg text-xs font-medium"
                  style={{
                    backgroundColor: 'var(--ds-surface-3)',
                    border: '1px solid var(--ds-danger)',
                    color: 'var(--ds-danger)',
                  }}
                >
                  {error}
                </div>
              )}

              {info.signedAt ? (
                <div
                  className="p-4 rounded-xl space-y-3 text-xs"
                  style={{
                    backgroundColor: 'var(--ds-accent-soft)',
                    border: '1px solid var(--ds-accent-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="w-5 h-5 shrink-0 mt-0.5"
                        style={{ color: 'var(--ds-ok)' }}
                      />
                      <div>
                        <p className="font-bold" style={{ color: 'var(--ds-ink)' }}>
                          Kvitterad och signerad
                        </p>
                        <p className="mt-0.5" style={{ color: 'var(--ds-ink)' }}>
                          Mottagare: <strong>{info.signedName}</strong>
                        </p>
                        <p
                          className="font-mono text-[11px] tabular-nums mt-0.5"
                          style={{ color: 'var(--ds-muted)' }}
                        >
                          Signerad {formatSignedStamp(info.signedAt)}
                        </p>
                      </div>
                    </div>

                    <IconActionButton action="print"
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-lg cursor-pointer print:hidden"
                      style={{
                        backgroundColor: 'var(--ds-surface)',
                        color: 'var(--ds-ink)',
                        border: '1px solid var(--ds-border)',
                      }}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Skriv ut</span>
                    </IconActionButton>
                  </div>

                  {info.signatureDataUrl && (
                    <div
                      className="rounded-lg p-3 bg-white"
                      style={{ border: '1px solid var(--ds-border)' }}
                    >
                      <span className="block text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                        Digital signatur
                      </span>
                      <img
                        src={info.signatureDataUrl}
                        alt={`Signatur för ${info.signedName}`}
                        className="max-h-28 w-auto mx-auto object-contain"
                      />
                    </div>
                  )}

                  {(photoObjectUrl || sanitizeHttpUrl(info.photoReceiptUrl)) && (
                    <div
                      className="rounded-lg p-3 bg-white space-y-1.5"
                      style={{ border: '1px solid var(--ds-border)' }}
                    >
                      <span className="block text-[10px] uppercase tracking-wide text-slate-500">
                        Fotokvittens
                      </span>
                      {photoObjectUrl ? (
                        <img
                          src={photoObjectUrl}
                          alt={info.photoReceiptName || 'Fotokvittens'}
                          className="max-h-48 w-auto mx-auto object-contain rounded"
                        />
                      ) : (
                        <a
                          href={sanitizeHttpUrl(info.photoReceiptUrl) || undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium underline"
                          style={{ color: 'var(--ds-accent)' }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{info.photoReceiptName || 'Öppna fotokvittens'}</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSign} className="space-y-4">
                  <div>
                    <label
                      className="block text-xs font-semibold mb-1"
                      style={{ color: 'var(--ds-ink)' }}
                    >
                      Namnförtydligande (mottagare) *
                    </label>
                    <input
                      type="text"
                      required
                      value={signedName}
                      onChange={(e) => setSignedName(e.target.value)}
                      placeholder="Förnamn Efternamn"
                      className="w-full px-3 py-2 rounded-lg text-xs"
                      style={{
                        backgroundColor: 'var(--ds-surface)',
                        color: 'var(--ds-ink)',
                        border: '1px solid var(--ds-border)',
                      }}
                    />
                  </div>

                  <SignaturePad
                    onChange={setSignatureDataUrl}
                    disabled={submitting}
                  />

                  <label
                    className="flex items-start gap-2 text-xs cursor-pointer"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(e) => setAccepted(e.target.checked)}
                      className="mt-0.5 rounded"
                    />
                    <span>
                      Jag bekräftar att jag mottagit {(info.kind || 'tagg').toLowerCase()}
                      {info.keyNumber ? ` ${info.keyNumber}` : ''} och ansvarar för att den förvaras
                      säkert samt återlämnas vid avslutad tjänstgöring.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={
                      submitting || !accepted || !signedName.trim() || !signatureDataUrl
                    }
                    className="ds-btn-primary w-full py-2.5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Signerar...' : 'Signera taggkvittens'}
                  </button>
                </form>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
