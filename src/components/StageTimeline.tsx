import React from 'react';
import { Check, Circle } from 'lucide-react';

export interface StageCheckpoint {
  id: string;
  text: string;
  done: boolean;
  meta?: string;
  onToggle?: () => void;
}

export interface StageMetaRow {
  label: string;
  value: string;
}

export interface StageTimelineItem {
  id: string;
  label: string;
  description?: string;
  dateLabel?: string;
  metaRows?: StageMetaRow[];
  checkpoints?: StageCheckpoint[];
}

interface StageTimelineProps {
  stages: StageTimelineItem[];
  currentStageId: string;
  canEdit?: boolean;
  onSelectStage?: (stageId: string) => void;
  footerSlot?: React.ReactNode;
}

export const StageTimeline: React.FC<StageTimelineProps> = ({
  stages,
  currentStageId,
  canEdit = true,
  onSelectStage,
  footerSlot,
}) => {
  const currentIdx = Math.max(
    0,
    stages.findIndex((s) => s.id === currentStageId)
  );

  return (
    <div
      className="rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4"
      style={{
        backgroundColor: 'var(--ds-surface)',
        border: '1px solid var(--ds-border)',
        borderRadius: 'var(--ds-radius)',
        boxShadow: 'var(--ds-shadow)',
      }}
    >
      <div className="relative pl-6 space-y-5">
        {stages.map((stage, idx) => {
          const isCompleted = idx < currentIdx;
          const isCurrent = idx === currentIdx;
          const isUpcoming = idx > currentIdx;
          const isLast = idx === stages.length - 1;

          return (
            <div key={stage.id} className="relative">
              {/* Connecting vertical line */}
              {!isLast && (
                <span
                  aria-hidden="true"
                  className="absolute -left-[18px] top-4 bottom-[-24px] w-[2px]"
                  style={{
                    backgroundColor: isCompleted ? 'var(--ds-ok)' : 'var(--ds-border)',
                  }}
                />
              )}

              {/* Stage node */}
              <span
                aria-hidden="true"
                className="absolute -left-6 top-0.5 flex items-center justify-center"
                style={{ width: 16, height: 16 }}
              >
                {isCurrent ? (
                  <span
                    className="w-4 h-4 rounded-full flex items-center justify-center"
                    style={{
                      backgroundColor: 'var(--ds-accent-soft)',
                      border: '2px solid var(--ds-accent)',
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--ds-accent)' }}
                    />
                  </span>
                ) : (
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{
                      backgroundColor: isCompleted ? 'var(--ds-ok)' : 'var(--ds-muted)',
                      opacity: isUpcoming ? 0.45 : 1,
                    }}
                  />
                )}
              </span>

              {/* Stage body */}
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || !onSelectStage}
                    onClick={() => canEdit && onSelectStage?.(stage.id)}
                    title={
                      canEdit && onSelectStage
                        ? `Byt steg till ${stage.label}`
                        : stage.label
                    }
                    className={`ds-no-touch-min text-left leading-snug transition-colors ${
                      canEdit && onSelectStage ? 'cursor-pointer hover:underline' : 'cursor-default'
                    }`}
                    style={{
                      color: isUpcoming ? 'var(--ds-muted)' : 'var(--ds-ink)',
                      fontWeight: isCurrent || isCompleted ? 600 : 500,
                      fontSize: '0.8125rem',
                    }}
                  >
                    {stage.label}
                  </button>
                  {stage.dateLabel && (
                    <span
                      className="font-mono text-[11px] tabular-nums shrink-0"
                      style={{
                        color: isCurrent ? 'var(--ds-accent)' : 'var(--ds-muted)',
                      }}
                    >
                      {stage.dateLabel}
                    </span>
                  )}
                </div>

                {stage.description && (
                  <p
                    className="text-xs leading-relaxed"
                    style={{
                      color: isUpcoming ? 'var(--ds-muted)' : 'var(--ds-ink)',
                      opacity: isUpcoming ? 0.72 : 0.86,
                    }}
                  >
                    {stage.description}
                  </p>
                )}

                {stage.metaRows && stage.metaRows.length > 0 && (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pt-0.5 text-xs">
                    {stage.metaRows.map((row) => (
                      <React.Fragment key={row.label}>
                        <dt className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                          {row.label}
                        </dt>
                        <dd
                          className="truncate font-medium tabular-nums"
                          style={{ color: 'var(--ds-ink)' }}
                        >
                          {row.value || '–'}
                        </dd>
                      </React.Fragment>
                    ))}
                  </dl>
                )}

                {stage.checkpoints && stage.checkpoints.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {stage.checkpoints.map((cp) => {
                      const clickable = Boolean(canEdit && cp.onToggle);
                      return (
                        <button
                          key={cp.id}
                          type="button"
                          disabled={!clickable}
                          onClick={() => clickable && cp.onToggle?.()}
                          className={`ds-no-touch-min w-full flex items-start gap-2 text-left text-xs rounded px-1.5 py-0.5 transition-colors ${
                            clickable ? 'cursor-pointer hover:opacity-85' : 'cursor-default'
                          }`}
                          style={{
                            color: cp.done ? 'var(--ds-ink)' : 'var(--ds-muted)',
                          }}
                        >
                          {cp.done ? (
                            <Check
                              className="w-3.5 h-3.5 mt-0.5 shrink-0"
                              style={{ color: 'var(--ds-ok)' }}
                            />
                          ) : (
                            <Circle
                              className="w-3.5 h-3.5 mt-0.5 shrink-0"
                              style={{ color: 'var(--ds-muted)', opacity: 0.6 }}
                            />
                          )}
                          <span className={cp.done ? 'font-medium' : ''}>
                            {cp.text}
                            {cp.meta ? ` · ${cp.meta}` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {footerSlot && (
        <div
          className="pt-3"
          style={{ borderTop: '1px solid var(--ds-border-soft)' }}
        >
          {footerSlot}
        </div>
      )}
    </div>
  );
};
