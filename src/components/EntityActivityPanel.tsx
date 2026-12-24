import { IconActionButton } from './IconActionButton';
import React, { useMemo, useState } from 'react';
import { History, MessageSquare, Plus, Send, X } from 'lucide-react';
import { WorkOrderLogEntry } from '../types/index.ts';

interface EntityActivityPanelProps {
  title?: string;
  entries: WorkOrderLogEntry[];
  canEdit?: boolean;
  emptyText?: string;
  onAddEntry?: (text: string) => Promise<void>;
}

const SYSTEM_LOG_PREFIX_RE =
  /^(Bifogade fil|Laddade upp|Tog bort fil|Ärende skapat|Status ändrad|Tilldelad|Arkiverad|Återställd|Stängd via|Massuppdaterad|Sammanslaget|Importerad|Importerat|Låste upp|Ärendet skapades)/i;

function isMessageEntry(entry: WorkOrderLogEntry): boolean {
  if (entry.kind === 'customer_message' || entry.kind === 'customer_reply') {
    return true;
  }
  if (
    entry.kind === 'status' ||
    entry.kind === 'assign' ||
    entry.kind === 'order' ||
    entry.kind === 'system'
  ) {
    return false;
  }
  const txt = (entry.text || '').trim();
  if (!txt) return false;
  return !SYSTEM_LOG_PREFIX_RE.test(txt);
}

function getInitials(name: string): string {
  const parts = String(name || 'HV')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return String(parts[0] || 'HV')
    .slice(0, 2)
    .toUpperCase();
}

function formatLogStamp(iso: string): string {
  if (!iso) return '–';
  if (iso.length >= 16 && iso.includes('T')) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso.slice(0, 16);
}

export const EntityActivityPanel: React.FC<EntityActivityPanelProps> = ({
  title,
  entries,
  canEdit = true,
  emptyText = 'Inga meddelanden ännu.',
  onAddEntry,
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [showDetailedLog, setShowDetailedLog] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const messageEntries = useMemo(() => entries.filter(isMessageEntry), [entries]);
  const detailLogCount = entries.length - messageEntries.length;
  const visibleEntries = showDetailedLog ? entries : messageEntries;

  const heading = showDetailedLog
    ? title || 'Detaljerad logg'
    : title && title !== 'Loggen'
    ? title
    : 'Meddelanden';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !onAddEntry || submitting) return;
    setSubmitting(true);
    try {
      await onAddEntry(trimmed);
      setDraft('');
      setComposerOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="rounded-xl overflow-hidden flex flex-col"
      style={{
        backgroundColor: 'var(--ds-surface)',
        border: '1px solid var(--ds-border)',
        borderRadius: 'var(--ds-radius)',
        boxShadow: 'var(--ds-shadow)',
      }}
    >
      {/* Header */}
      <div
        className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
        style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <h3
            className="text-sm font-semibold tracking-tight truncate"
            style={{ color: 'var(--ds-ink)' }}
          >
            {heading}
          </h3>
          <span
            className="font-mono text-[11px] tabular-nums"
            style={{ color: 'var(--ds-muted)' }}
          >
            ({visibleEntries.length})
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {detailLogCount > 0 && (
            <button
              type="button"
              onClick={() => setShowDetailedLog((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: showDetailedLog ? 'var(--ds-surface-3)' : 'transparent',
                color: showDetailedLog ? 'var(--ds-ink)' : 'var(--ds-muted)',
                border: '1px solid var(--ds-border)',
                borderRadius: 'var(--ds-btn-r)',
              }}
              title={
                showDetailedLog
                  ? 'Visa endast skrivna meddelanden'
                  : 'Visa detaljerad händelselogg'
              }
            >
              <History className="w-3 h-3" />
              <span>
                {showDetailedLog ? 'Meddelanden' : `Detaljer (+${detailLogCount})`}
              </span>
            </button>
          )}

          {canEdit && onAddEntry && (
            <IconActionButton action={composerOpen ? 'close' : 'add'}
              type="button"
              onClick={() => setComposerOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors"
              style={{
                backgroundColor: composerOpen ? 'var(--ds-surface-3)' : 'transparent',
                color: 'var(--ds-accent)',
                border: '1px solid var(--ds-border)',
                borderRadius: 'var(--ds-btn-r)',
              }}
            >
              {composerOpen ? (
                <>
                  <X className="w-3.5 h-3.5" />
                  <span>Stäng</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nytt</span>
                </>
              )}
            </IconActionButton>
          )}
        </div>
      </div>

      {/* Inline composer */}
      {canEdit && onAddEntry && composerOpen && (
        <form
          onSubmit={handleSubmit}
          className="p-3 flex flex-col gap-2"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderBottom: '1px solid var(--ds-border-soft)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold" style={{ color: 'var(--ds-ink)' }}>
              Nytt meddelande
            </span>
            <IconActionButton action="close"
              type="button"
              onClick={() => {
                setComposerOpen(false);
                setDraft('');
              }}
              aria-label="Stäng meddelande"
              className="ds-no-touch-min p-1 rounded cursor-pointer"
              style={{ color: 'var(--ds-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </IconActionButton>
          </div>
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Skriv meddelande eller anteckning..."
            className="w-full px-2.5 py-2 text-xs rounded-lg resize-none focus:outline-none"
            style={{
              backgroundColor: 'var(--ds-surface)',
              color: 'var(--ds-ink)',
              border: '1px solid var(--ds-border)',
            }}
            autoFocus
          />
          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={!draft.trim() || submitting}
              className="ds-btn-primary cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3 h-3" />
              <span>{submitting ? 'Sparar...' : 'Skicka'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Feed */}
      <div className="p-3 space-y-2.5 max-h-80 overflow-y-auto">
        {visibleEntries.length === 0 ? (
          <div className="py-4 text-center space-y-1.5">
            <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
              {emptyText}
            </p>
            {!showDetailedLog && detailLogCount > 0 && (
              <IconActionButton action="preview"
                type="button"
                onClick={() => setShowDetailedLog(true)}
                className="text-[11px] font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--ds-accent)' }}
              >
                Visa detaljerad logg ({detailLogCount})
              </IconActionButton>
            )}
          </div>
        ) : (
          visibleEntries.map((entry) => {
            const isMsg = isMessageEntry(entry);
            return (
              <div key={entry.id} className="flex items-start gap-2.5">
                <div
                  aria-hidden="true"
                  className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5"
                  style={
                    isMsg
                      ? {
                          backgroundColor: 'var(--ds-accent-soft)',
                          border: '1px solid var(--ds-accent-border)',
                          color: 'var(--ds-accent)',
                        }
                      : {
                          backgroundColor: 'var(--ds-surface-2)',
                          border: '1px solid var(--ds-border-soft)',
                          color: 'var(--ds-muted)',
                        }
                  }
                >
                  {isMsg ? (
                    <MessageSquare className="w-3.5 h-3.5" />
                  ) : (
                    <History className="w-3.5 h-3.5" />
                  )}
                </div>

                <div
                  className="flex-1 min-w-0 rounded-lg px-3 py-2 text-xs"
                  style={{
                    backgroundColor: isMsg ? 'var(--ds-surface-2)' : 'transparent',
                    border: '1px solid var(--ds-border-soft)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                      style={
                        isMsg
                          ? {
                              backgroundColor: 'var(--ds-accent)',
                              color: 'var(--ds-accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--ds-surface-3)',
                              color: 'var(--ds-muted)',
                            }
                      }
                    >
                      {getInitials(entry.by)}
                    </span>
                    <span
                      className="font-semibold truncate"
                      style={{ color: isMsg ? 'var(--ds-ink)' : 'var(--ds-muted)' }}
                    >
                      {entry.by || 'System'}
                    </span>
                    <span
                      className="font-mono text-[11px] tabular-nums ml-auto shrink-0"
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      {formatLogStamp(entry.at)}
                    </span>
                  </div>
                  <p
                    className="mt-1.5 leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: isMsg ? 'var(--ds-ink)' : 'var(--ds-muted)', opacity: isMsg ? 0.95 : 0.9 }}
                  >
                    {entry.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
