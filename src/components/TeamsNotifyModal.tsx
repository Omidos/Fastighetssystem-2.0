import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Project } from '../types/index.ts';
import {
  X,
  Share2,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
} from 'lucide-react';

interface TeamsNotifyModalProps {
  project: Project;
  isOpen: boolean;
  onClose: () => void;
  onSend: (projectId: string, title: string, body: string, urgent: boolean) => Promise<void>;
}

export const TeamsNotifyModal: React.FC<TeamsNotifyModalProps> = ({
  project,
  isOpen,
  onClose,
}) => {
  const [title, setTitle] = useState(`Uppdatering: ${project.name || 'Projekt'}`);
  const [body, setBody] = useState(
    `Projektets fysiska framdrift är nu ${project.progressPercent ?? 0}%.`
  );
  const [urgent, setUrgent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(`Uppdatering: ${project.name || 'Projekt'}`);
    setBody(
      `Projektets fysiska framdrift är nu ${project.progressPercent ?? 0}%.`
    );
    setUrgent(false);
    setFeedback(null);
    setCopied(false);
  }, [isOpen, project]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const fullShareText = `${urgent ? '[KRITISK DRIFTSTÖRNING] ' : ''}${title.trim()}\n\n${body.trim()}`;

  const handleCopy = async () => {
    setFeedback(null);
    try {
      await navigator.clipboard.writeText(fullShareText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ kind: 'err', text: 'Kunde inte kopiera. Markera texten och kopiera den manuellt.' });
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Teams-utkast"
      className="ds-modal-backdrop"
    >
      <form
        onSubmit={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
        className="ds-modal-panel max-w-lg"
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div
              className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-accent) 12%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-accent) 32%, transparent)',
                color: 'var(--ds-accent)',
              }}
            >
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                Teams-utkast
              </h3>
              <p className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                {project.teamsChannelName ? 'Kanal: ' + project.teamsChannelName : 'Välj kanal i Teams.'} Kopiera texten och skicka i Teams.
              </p>
            </div>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            aria-label="Stäng och backa"
            title="Stäng (Esc)"
            data-tooltip="Stäng"
            className="ds-icon-btn ds-btn-secondary shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
          <div>
            <label
              className="block text-xs font-semibold mb-1"
              style={{ color: 'var(--ds-muted)' }}
            >
              Rubrik
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="ds-input text-xs"
            />
          </div>

          <div>
            <label
              className="block text-xs font-semibold mb-1"
              style={{ color: 'var(--ds-muted)' }}
            >
              Meddelande / Lägesrapport
            </label>
            <textarea
              rows={4}
              required
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="ds-input text-xs resize-y"
            />
          </div>

          <div
            className="flex items-center gap-2 p-2.5 rounded-lg border"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ds-warn) 12%, var(--ds-surface))',
              borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
            }}
          >
            <input
              type="checkbox"
              id="modal-urgent"
              checked={urgent}
              onChange={(e) => setUrgent(e.target.checked)}
              className="rounded cursor-pointer shrink-0"
            />
            <label
              htmlFor="modal-urgent"
              title="Markera som kritisk driftstörning / vårdpåverkan"
              className="text-xs font-medium cursor-pointer"
              style={{ color: 'var(--ds-ink-strong)' }}
            >
              Kritisk driftstörning (röd flagga)
            </label>
          </div>

          {feedback && (
            <div
              role="alert"
              className="p-2.5 rounded-lg border text-xs flex items-center gap-2"
              style={
                feedback.kind === 'err'
                  ? {
                      backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                      borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                      color: 'var(--ds-ink-strong)',
                    }
                  : {
                      backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))',
                      borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                      color: 'var(--ds-ink-strong)',
                    }
              }
            >
              {feedback.kind === 'err' ? (
                <AlertTriangle
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--ds-danger)' }}
                />
              ) : (
                <CheckCircle2
                  className="w-4 h-4 shrink-0"
                  style={{ color: 'var(--ds-ok)' }}
                />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <IconActionButton action="copy"
            type="button"
            onClick={() => void handleCopy()}
            title="Kopiera meddelande"
            className="ds-btn-secondary inline-flex items-center gap-1 text-xs cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Kopierad' : 'Kopiera'}</span>
          </IconActionButton>

          <a href="https://teams.microsoft.com/" target="_blank" rel="noopener noreferrer" className="ds-btn-primary">
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            Öppna Teams
          </a>
        </div>
      </form>
    </div>,
    document.body
  );
};


