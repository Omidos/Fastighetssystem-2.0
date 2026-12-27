import React from 'react';

interface SkeletonProps {
  label?: string;
}

export const CardGridSkeleton: React.FC<SkeletonProps & { count?: number }> = ({
  count = 6,
  label = 'Laddar kort…',
}) => (
  <div role="status" aria-busy="true" aria-label={label} className="ds-card-grid">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="ds-card p-4 space-y-3" aria-hidden="true">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="aspect-square w-9 rounded-xl ds-skeleton-pulse" />
            <div className="h-5 w-16 rounded-md ds-skeleton-pulse" />
          </div>
          <div className="h-5 w-14 rounded-full ds-skeleton-pulse" />
        </div>
        <div className="space-y-2">
          <div className="h-4 w-3/4 rounded ds-skeleton-pulse" />
          <div className="h-3.5 w-1/2 rounded ds-skeleton-pulse" />
        </div>
        <div className="pt-2.5 border-t border-[var(--ds-border-soft)] flex items-center justify-between">
          <div className="flex gap-2">
            <div className="h-5 w-11 rounded-md ds-skeleton-pulse" />
            <div className="h-5 w-11 rounded-md ds-skeleton-pulse" />
          </div>
          <div className="h-4 w-4 rounded ds-skeleton-pulse" />
        </div>
      </div>
    ))}
    <span className="sr-only">{label}</span>
  </div>
);

export const TableRowsSkeleton: React.FC<SkeletonProps & { rows?: number }> = ({
  rows = 6,
  label = 'Laddar lista…',
}) => (
  <div role="status" aria-busy="true" aria-label={label} className="ds-card overflow-hidden">
    <div className="divide-y divide-[var(--ds-border-soft)]" aria-hidden="true">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="px-4 py-3 flex items-center gap-3">
          <div className="h-4 w-20 rounded ds-skeleton-pulse shrink-0" />
          <div className="h-4 flex-1 max-w-xs rounded ds-skeleton-pulse" />
          <div className="h-5 w-20 rounded-full ds-skeleton-pulse hidden sm:block" />
          <div className="h-4 w-24 rounded ds-skeleton-pulse hidden md:block ml-auto" />
        </div>
      ))}
    </div>
    <span className="sr-only">{label}</span>
  </div>
);

export const PageSkeleton: React.FC<SkeletonProps> = ({
  label = 'Laddar lokaler, ärenden, projekt och ekonomi…',
}) => (
  <div role="status" aria-busy="true" aria-label={label} className="space-y-4 py-2">
    <div className="ds-snap-row" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="ds-card ds-snap-item p-4 space-y-2">
          <div className="h-3 w-24 rounded ds-skeleton-pulse" />
          <div className="h-7 w-20 rounded ds-skeleton-pulse" />
        </div>
      ))}
    </div>
    <div className="ds-card p-3 flex items-center gap-2.5" aria-hidden="true">
      <div className="h-9 flex-1 max-w-md rounded-lg ds-skeleton-pulse" />
      <div className="h-9 w-24 rounded-lg ds-skeleton-pulse ml-auto" />
    </div>
    <CardGridSkeleton count={6} label={label} />
  </div>
);
