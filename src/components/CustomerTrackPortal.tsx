import React, { useEffect, useState } from 'react';
import { CustomerTrackPortalData, WorkOrderStatus } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';

interface CustomerTrackPortalProps {
  token: string;
  onExit?: () => void;
  onUpdated?: () => void;
}

function statusDisplay(status: WorkOrderStatus): {
  label: string;
  hint: string;
  tone: 'accent' | 'warn' | 'ok' | 'neutral';
} {
  switch (status) {
    case 'Ny':
      return {
        label: 'Registrerat',
        hint: 'Ditt ärende är mottaget och ligger i kön hos lokalsamordningen.',
        tone: 'accent',
      };
    case 'Tilldelad':
      return {
        label: 'Tilldelat handläggare',
        hint: 'Ärendet har tilldelats en ansvarig handläggare.',
        tone: 'accent',
      };
    case 'Pågår':
      return {
        label: 'Pågående',
        hint: 'Arbete eller felsökning pågår för att åtgärda ärendet.',
        tone: 'accent',
      };
    case 'Hos leverantör':
      return {
        label: 'Hos leverantör',
        hint: 'Ärendet har beställts hos extern leverantör för åtgärd.',
        tone: 'accent',
      };
    case 'Väntar':
      return {
        label: 'Väntar på svar / åtgärd',
        hint: 'Handläggaren inväntar kompletterande svar eller besked – svara gärna nedan.',
        tone: 'warn',
      };
    case 'Klart':
    case 'Stängd':
      return {
        label: 'Åtgärdat / Slutbesked',
        hint: 'Ärendet är markerat som klart. Om felet kvarstår kan du skriva en kommentar nedan så återöppnas ärendet.',
        tone: 'ok',
      };
    default:
      return {
        label: status,
        hint: '',
        tone: 'neutral',
      };
  }
}

function statusToneStyle(tone: 'accent' | 'warn' | 'ok' | 'neutral'): React.CSSProperties {
  if (tone === 'ok') {
    return {
      backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))',
      borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
      color: 'var(--ds-ink-strong)',
    };
  }
  if (tone === 'warn') {
    return {
      backgroundColor: 'color-mix(in srgb, var(--ds-warn) 12%, var(--ds-surface))',
      borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
      color: 'var(--ds-ink-strong)',
    };
  }
  if (tone === 'accent') {
    return {
      backgroundColor: 'var(--ds-accent-soft)',
      borderColor: 'var(--ds-accent-border)',
      color: 'var(--ds-ink-strong)',
    };
  }
  return {
    backgroundColor: 'var(--ds-surface-2)',
    borderColor: 'var(--ds-border)',
    color: 'var(--ds-ink-strong)',
  };
}

function formatStamp(iso: string | null | undefined): string {
  if (!iso) return '–';
  if (iso.length >= 16 && iso.includes('T')) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso.slice(0, 16);
}

export const CustomerTrackPortal: React.FC<CustomerTrackPortalProps> = ({
  token,
  onExit,
  onUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<CustomerTrackPortalData | null>(null);
  const [authorName, setAuthorName] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .getCustomerTrackPortal(token)
      .then((res) => {
        setInfo(res);
        if (res.reporterName) setAuthorName(res.reporterName);
      })
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : 'Spårningslänken är ogiltig eller kunde inte läsas.'
        )
      )
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const wasCompleted = Boolean(info?.canReopen);
      const updated = await api.submitCustomerTrackReply(token, {
        authorName: authorName.trim() || undefined,
        message: trimmed,
      });
      setInfo(updated);
      setMessage('');
      setFeedback(
        wasCompleted
          ? 'Din kommentar är sparad och ärendet har återöppnats automatiskt. Handläggaren har aviserats.'
          : 'Ditt svar har sparats i ärendet och handläggaren har aviserats.'
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte skicka svar');
    } finally {
      setSubmitting(false);
    }
  };

  const st = info ? statusDisplay(info.status) : null;
  const latestStaffMsg = info?.publicMessages.find((m) => m.kind === 'customer_message');

  return (
    <div
      className="min-h-screen py-6 px-3 sm:px-6"
      style={{ backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)' }}
    >
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ds-accent)' }}
              >
                Ärendestatus &amp; återkoppling
              </p>
              <h1
                className="text-base sm:text-lg font-bold leading-tight break-words"
                style={{ color: 'var(--ds-ink-strong)' }}
              >
                {info ? `${info.caseNo} · ${info.title}` : 'Följ ditt ärende'}
              </h1>
            </div>
          </div>

          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Tillbaka</span>
            </button>
          )}
        </div>

        <div className="ds-card p-5 sm:p-6 space-y-5">
          {loading ? (
            <div
              className="py-12 flex items-center justify-center gap-2 text-xs"
              style={{ color: 'var(--ds-muted)' }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--ds-accent)' }} />
              <span>Hämtar ärendestatus...</span>
            </div>
          ) : error && !info ? (
            <div
              className="p-4 rounded-xl text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))',
                border: '1px solid color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                color: 'var(--ds-danger)',
              }}
            >
              {error}
            </div>
          ) : info && st ? (
            <>
              {/* Current Status Banner */}
              <div className="p-4 rounded-xl border space-y-1" style={statusToneStyle(st.tone)}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {info.canReopen ? (
                      <CheckCircle2
                        className="w-4 h-4 shrink-0"
                        style={{ color: 'var(--ds-ok)' }}
                      />
                    ) : (
                      <Clock
                        className="w-4 h-4 shrink-0"
                        style={{
                          color: st.tone === 'warn' ? 'var(--ds-warn)' : 'var(--ds-accent)',
                        }}
                      />
                    )}
                    <span className="text-sm font-bold">{st.label}</span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                    Uppdaterat {formatStamp(info.updatedAt)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-ink)' }}>
                  {st.hint}
                </p>
              </div>

              {/* Slutbesked highlight when Klart/Stängd */}
              {info.canReopen && (
                <div
                  className="p-4 rounded-xl border space-y-1.5"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-ok) 10%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                  }}
                >
                  <p
                    className="text-xs font-bold flex items-center gap-1.5"
                    style={{ color: 'var(--ds-ink-strong)' }}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-ok)' }} />
                    <span>Slutbesked från lokalsamordningen</span>
                  </p>
                  <p
                    className="text-xs leading-relaxed whitespace-pre-wrap"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {latestStaffMsg
                      ? latestStaffMsg.text
                      : 'Ärendet har markerats som åtgärdat av handläggaren.'}
                  </p>
                  {info.closedAt && (
                    <p className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                      Klarmarkerat: {info.closedAt}
                    </p>
                  )}
                </div>
              )}

              {/* Public Property & Ticket Facts (never exposes internal cost/KSTL/notes) */}
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl p-3.5 text-xs"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                <div className="space-y-1">
                  <p className="flex items-center gap-1 font-medium" style={{ color: 'var(--ds-muted)' }}>
                    <Building2 className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                    <span>Lokal</span>
                  </p>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    {info.propertyName}
                  </p>
                  {info.propertyAddress && (
                    <p className="flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span>{info.propertyAddress}</span>
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <p className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                    Ärendeuppgifter
                  </p>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    {info.faultCategory}
                    {info.floor || info.room
                      ? ` · ${[info.floor, info.room].filter(Boolean).join(', ')}`
                      : ''}
                  </p>
                  <p style={{ color: 'var(--ds-muted)' }}>
                    Handläggare:{' '}
                    <strong style={{ color: 'var(--ds-ink-strong)' }}>
                      {info.assignedTo || 'Tilldelas'}
                    </strong>
                  </p>
                </div>
              </div>

              {info.description && (
                <div className="text-xs space-y-1" style={{ color: 'var(--ds-ink)' }}>
                  <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    Din beskrivning
                  </p>
                  <p
                    className="whitespace-pre-wrap leading-relaxed rounded-lg p-3"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      border: '1px solid var(--ds-border-soft)',
                    }}
                  >
                    {info.description}
                  </p>
                </div>
              )}

              {/* Public Conversation Timeline */}
              <div
                className="space-y-2.5 pt-3"
                style={{ borderTop: '1px solid var(--ds-border-soft)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2
                    className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    <MessageSquare className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                    <span>Meddelanden i ärendet ({info.publicMessages.length})</span>
                  </h2>
                </div>

                {info.publicMessages.length === 0 ? (
                  <p className="text-xs py-3" style={{ color: 'var(--ds-muted)' }}>
                    Inga meddelanden skickade ännu. Du kan skicka ett tillägg eller en fråga nedan.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {info.publicMessages.map((msg) => {
                      const isCustomer = msg.kind === 'customer_reply';
                      const isStatus = msg.kind === 'status';
                      return (
                        <div
                          key={msg.id}
                          className={`p-3 rounded-xl border text-xs space-y-1 ${
                            isStatus
                              ? ''
                              : isCustomer
                              ? 'ml-4 sm:ml-8'
                              : 'mr-4 sm:mr-8'
                          }`}
                          style={
                            isStatus
                              ? {
                                  backgroundColor: 'var(--ds-surface-2)',
                                  borderColor: 'var(--ds-border)',
                                  color: 'var(--ds-ink)',
                                }
                              : isCustomer
                              ? {
                                  backgroundColor: 'color-mix(in srgb, var(--ds-ok) 10%, var(--ds-surface))',
                                  borderColor: 'color-mix(in srgb, var(--ds-ok) 30%, transparent)',
                                  color: 'var(--ds-ink)',
                                }
                              : {
                                  backgroundColor: 'var(--ds-accent-soft)',
                                  borderColor: 'var(--ds-accent-border)',
                                  color: 'var(--ds-ink)',
                                }
                          }
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                              {msg.by}{' '}
                              <span className="font-normal text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                                {isStatus
                                  ? '· Statushändelse'
                                  : isCustomer
                                  ? '· Beställare'
                                  : '· Lokalsamordningen'}
                              </span>
                            </span>
                            <span
                              className="font-mono text-[11px] tabular-nums shrink-0"
                              style={{ color: 'var(--ds-muted)' }}
                            >
                              {formatStamp(msg.at)}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--ds-ink)' }}>
                            {msg.text}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {feedback && (
                <div
                  className="p-3 rounded-xl text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--ds-accent-soft)',
                    border: '1px solid var(--ds-accent-border)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  {feedback}
                </div>
              )}

              {error && (
                <div
                  className="p-3 rounded-xl text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))',
                    border: '1px solid color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-danger)',
                  }}
                >
                  {error}
                </div>
              )}

              {/* Customer Reply / Reopen Form */}
              <form
                onSubmit={handleSubmit}
                className="space-y-3 pt-3"
                style={{ borderTop: '1px solid var(--ds-border-soft)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                    {info.canReopen
                      ? 'Kommentera för att återöppna'
                      : 'Skriv svar eller tillägg'}
                  </label>
                </div>

                <div>
                  <label
                    className="block text-[11px] font-medium mb-1"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Ditt namn
                  </label>
                  <input
                    type="text"
                    value={authorName}
                    onChange={(e) => setAuthorName(e.target.value)}
                    placeholder="Förnamn Efternamn"
                    className="ds-input w-full sm:w-72 text-xs"
                  />
                </div>

                <div>
                  <label
                    className="block text-[11px] font-medium mb-1"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Meddelande *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={
                      info.canReopen
                        ? 'Beskriv vad som fortfarande inte fungerar så återöppnas samma ärende...'
                        : 'Skriv ditt svar här (sparas direkt i ärendet)...'
                    }
                    className="ds-input w-full text-xs"
                  />
                  <p className="text-[11px] mt-1" style={{ color: 'var(--ds-muted)' }}>
                    Obs: Ange inga personnummer eller känsliga uppgifter om boende (GDPR).
                  </p>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting || !message.trim()}
                    className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {info.canReopen ? (
                      <RotateCcw className="w-3.5 h-3.5" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {submitting
                        ? 'Skickar...'
                        : info.canReopen
                        ? 'Återöppna'
                        : 'Skicka svar'}
                    </span>
                  </button>
                </div>
              </form>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
