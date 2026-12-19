import React from 'react';
import {
  WHEEL_MONTH_NAMES,
  WHEEL_MONTH_SHORT,
  WheelKluster,
  WheelPortfolioItem,
} from '../utils/annualWheelPortfolio.ts';

const BAR_MONTH_COLORS = [
  '#3b82f6',
  '#60a5fa',
  '#10b981',
  '#059669',
  '#34d399',
  '#f59e0b',
  '#fbbf24',
  '#d97706',
  '#f43f5e',
  '#e11d48',
  '#fb7185',
  '#1e40af',
];

const KLUSTER_META: { key: WheelKluster; label: string; color: string }[] = [
  { key: 'LS1', label: 'LS1', color: '#f59e0b' },
  { key: 'Brand', label: 'Brand', color: '#f43f5e' },
  { key: 'LS2', label: 'LS2', color: '#a855f7' },
  { key: 'Passage', label: 'Passage', color: '#3b82f6' },
  { key: 'Ospecificerat', label: 'Övrigt', color: '#94a3b8' },
];

interface MonthlyLoadChartProps {
  items: WheelPortfolioItem[];
  actionMonthCounts?: number[];
  selectedMonth: number | null;
  onSelectMonth: (monthIndex1Based: number) => void;
}

export const MonthlyLoadBarChart: React.FC<MonthlyLoadChartProps> = ({
  items,
  actionMonthCounts,
  selectedMonth,
  onSelectMonth,
}) => {
  const counts = WHEEL_MONTH_NAMES.map((mName, idx) => {
    const pCount = items.filter((p) => p.months.includes(mName)).length;
    const aCount = actionMonthCounts ? actionMonthCounts[idx] || 0 : 0;
    return pCount + aCount;
  });

  const maxVal = Math.max(1, ...counts);
  const scheduledCount = items.filter((p) => p.months.length > 0).length;
  const unscheduledCount = items.length - scheduledCount;

  const peakIdx = counts.reduce((best, val, idx) => (val > counts[best] ? idx : best), 0);

  const chartH = 156;
  const chartW = 500;
  const padL = 26;
  const padR = 10;
  const padT = 16;
  const padB = 24;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const step = innerW / 12;
  const barW = Math.min(26, step * 0.64);

  return (
    <div className="ds-panel p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
            Månadsbelastning &amp; Tidslinje
          </h3>
          <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
            Klicka på en stapel för att filtrera månaden
          </p>
        </div>
        <span
          className="text-[11px] font-semibold px-2 py-0.5 rounded-md border"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border)',
            color: 'var(--ds-muted)',
          }}
        >
          Jan – Dec
        </span>
      </div>

      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Månadsbelastning Jan till Dec"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padT + innerH * (1 - frac);
          const tickVal = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line
                x1={padL}
                x2={chartW - padR}
                y1={y}
                y2={y}
                stroke="var(--ds-border-soft)"
                strokeWidth={1}
              />
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill="var(--ds-muted)"
              >
                {tickVal}
              </text>
            </g>
          );
        })}

        {counts.map((c, idx) => {
          const mNum = idx + 1;
          const h = c > 0 ? Math.max(4, (c / maxVal) * innerH) : 2;
          const x = padL + idx * step + (step - barW) / 2;
          const y = padT + innerH - h;
          const isSel = selectedMonth === mNum;
          const dimmed = selectedMonth !== null && !isSel;

          return (
            <g
              key={WHEEL_MONTH_SHORT[idx]}
              onClick={() => onSelectMonth(mNum)}
              className="cursor-pointer"
              opacity={dimmed ? 0.35 : 1}
            >
              <title>{`${WHEEL_MONTH_NAMES[idx]}: ${c} aktiviteter`}</title>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={4}
                fill={BAR_MONTH_COLORS[idx]}
                stroke={isSel ? 'var(--ds-ink-strong)' : 'none'}
                strokeWidth={isSel ? 2 : 0}
              />
              {c > 0 && (
                <text
                  x={x + barW / 2}
                  y={y - 4}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fill="var(--ds-ink)"
                >
                  {c}
                </text>
              )}
              <text
                x={x + barW / 2}
                y={chartH - 7}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight={isSel ? '800' : '600'}
                fill={isSel ? 'var(--ds-accent)' : 'var(--ds-muted)'}
              >
                {WHEEL_MONTH_SHORT[idx]}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        className="mt-3 pt-3 border-t grid grid-cols-2 gap-2.5 text-xs"
        style={{ borderColor: 'var(--ds-border-soft)' }}
      >
        <div
          className="p-2.5 rounded-lg border"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border-soft)',
          }}
        >
          <div className="flex items-center justify-between font-semibold">
            <span style={{ color: 'var(--ds-ink)' }}>Tidsatta projekt:</span>
            <span className="font-mono font-bold tabular-nums" style={{ color: 'var(--ds-accent)' }}>
              {scheduledCount} st
            </span>
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            {counts[peakIdx] > 0
              ? `Toppmånad: ${WHEEL_MONTH_NAMES[peakIdx]} (${counts[peakIdx]} st)`
              : 'Inga tidsatta aktiviteter ännu'}
          </p>
        </div>
        <div
          className="p-2.5 rounded-lg border"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border-soft)',
          }}
        >
          <div className="flex items-center justify-between font-semibold">
            <span style={{ color: 'var(--ds-ink)' }}>Ej månadssatta:</span>
            <span className="font-mono font-bold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
              {unscheduledCount} st
            </span>
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            Under utredning eller löpande avrop
          </p>
        </div>
      </div>
    </div>
  );
};

interface KlusterDonutChartProps {
  items: WheelPortfolioItem[];
  onSelectKluster?: (kluster: WheelKluster) => void;
}

export const KlusterDonutChart: React.FC<KlusterDonutChartProps> = ({
  items,
  onSelectKluster,
}) => {
  const total = items.length;
  const slices = KLUSTER_META.map((m) => ({
    ...m,
    count: items.filter((p) => p.kluster === m.key).length,
  }));

  const radius = 56;
  const strokeWidth = 20;
  const circumference = 2 * Math.PI * radius;
  let runningOffset = 0;

  return (
    <div className="ds-panel p-5 flex flex-col justify-between h-full">
      <div className="mb-3">
        <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
          Projekt per Kluster
        </h3>
        <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          Volymfördelning mellan verksamhetsområden
        </p>
      </div>

      <div className="flex items-center justify-center my-2">
        <svg viewBox="0 0 160 160" className="w-40 h-40 select-none" role="img" aria-label="Projekt per Kluster">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="var(--ds-surface-3)"
            strokeWidth={strokeWidth}
          />
          {total > 0 &&
            slices.map((s) => {
              if (s.count === 0) return null;
              const segLen = (s.count / total) * circumference;
              const dashArray = `${Math.max(1, segLen - 1.5)} ${circumference}`;
              const offset = -runningOffset;
              runningOffset += segLen;
              return (
                <circle
                  key={s.key}
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={dashArray}
                  strokeDashoffset={offset}
                  transform="rotate(-90 80 80)"
                  className={onSelectKluster ? 'cursor-pointer transition-opacity hover:opacity-80' : ''}
                  onClick={() => onSelectKluster?.(s.key)}
                >
                  <title>{`${s.label}: ${s.count} st (${Math.round((s.count / total) * 100)}%)`}</title>
                </circle>
              );
            })}
          <text
            x="80"
            y="76"
            textAnchor="middle"
            fontSize="20"
            fontWeight="800"
            fill="var(--ds-ink-strong)"
          >
            {total}
          </text>
          <text
            x="80"
            y="93"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="600"
            fill="var(--ds-muted)"
          >
            PROJEKT
          </text>
        </svg>
      </div>

      <div
        className="mt-3 pt-2.5 border-t grid grid-cols-2 gap-1.5 text-xs"
        style={{ borderColor: 'var(--ds-border-soft)' }}
      >
        {slices.slice(0, 4).map((s) => {
          const pct = total > 0 ? Math.round((s.count / total) * 100) : 0;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelectKluster?.(s.key)}
              className="flex items-center gap-1.5 text-left hover:underline cursor-pointer"
              style={{ color: 'var(--ds-ink)' }}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
              <span className="truncate">
                {s.label}: <strong className="tabular-nums">{s.count}</strong> ({pct}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface BudgetCompareChartProps {
  items: WheelPortfolioItem[];
}

export const BudgetVsCalcBarChart: React.FC<BudgetCompareChartProps> = ({ items }) => {
  const klusters: WheelKluster[] = ['Passage', 'Brand', 'LS1', 'LS2'];
  const data = klusters.map((k) => {
    const subset = items.filter((p) => p.kluster === k);
    return {
      kluster: k,
      budget: subset.reduce((s, p) => s + (p.budget_tkr || 0), 0),
      invest: subset.reduce((s, p) => s + (p.invest_tkr || 0), 0),
    };
  });

  const maxVal = Math.max(100, ...data.flatMap((d) => [d.budget, d.invest]));

  const w = 340;
  const h = 164;
  const padL = 42;
  const padR = 10;
  const padT = 18;
  const padB = 24;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const groupW = innerW / klusters.length;
  const barW = Math.min(22, groupW * 0.32);

  return (
    <div className="ds-panel p-5 flex flex-col justify-between h-full">
      <div className="mb-2">
        <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
          Investering: Budget vs Kalkyl (tkr)
        </h3>
        <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          Beslutad budget jämfört med kalkyl per kluster
        </p>
      </div>

      <div className="flex items-center gap-4 text-[11px] font-medium mb-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
          <span style={{ color: 'var(--ds-ink)' }}>Budget</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500" />
          <span style={{ color: 'var(--ds-ink)' }}>Kalkyl</span>
        </span>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto select-none" role="img" aria-label="Budget mot Kalkyl">
        {[0, 0.5, 1].map((frac) => {
          const y = padT + innerH * (1 - frac);
          const v = Math.round(maxVal * frac);
          return (
            <g key={frac}>
              <line x1={padL} x2={w - padR} y1={y} y2={y} stroke="var(--ds-border-soft)" strokeWidth={1} />
              <text x={padL - 5} y={y + 3} textAnchor="end" fontSize="8.5" fill="var(--ds-muted)">
                {v >= 1000 ? `${(v / 1000).toFixed(1)}M` : `${v}k`}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padL + idx * groupW + groupW / 2;
          const bH = d.budget > 0 ? Math.max(3, (d.budget / maxVal) * innerH) : 1;
          const iH = d.invest > 0 ? Math.max(3, (d.invest / maxVal) * innerH) : 1;
          return (
            <g key={d.kluster}>
              <rect
                x={cx - barW - 2}
                y={padT + innerH - bH}
                width={barW}
                height={bH}
                rx={3}
                fill="#10b981"
              >
                <title>{`${d.kluster} Budget: ${d.budget.toLocaleString('sv-SE')} tkr`}</title>
              </rect>
              <rect
                x={cx + 2}
                y={padT + innerH - iH}
                width={barW}
                height={iH}
                rx={3}
                fill="#6366f1"
              >
                <title>{`${d.kluster} Kalkyl: ${d.invest.toLocaleString('sv-SE')} tkr`}</title>
              </rect>
              <text
                x={cx}
                y={h - 7}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="600"
                fill="var(--ds-muted)"
              >
                {d.kluster}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        className="mt-2 pt-2.5 border-t text-[11px] flex items-center justify-between"
        style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
      >
        <span>
          Totalt budget:{' '}
          <strong className="tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
            {data.reduce((s, d) => s + d.budget, 0).toLocaleString('sv-SE')} tkr
          </strong>
        </span>
        <span>
          Kalkyl:{' '}
          <strong className="tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
            {data.reduce((s, d) => s + d.invest, 0).toLocaleString('sv-SE')} tkr
          </strong>
        </span>
      </div>
    </div>
  );
};

interface TopHandlersChartProps {
  items: WheelPortfolioItem[];
  onSelectHandler?: (name: string) => void;
}

export const TopHandlersBarChart: React.FC<TopHandlersChartProps> = ({
  items,
  onSelectHandler,
}) => {
  const countsMap = new Map<string, number>();
  items.forEach((p) => {
    const raw = (p.ansvarig || 'Ej tilldelad').trim();
    // Split multi-person entries like "Exempelperson, Projektsamordnare" or "Hanna/Ahmed"
    const names = raw
      .split(/[,/&]+/)
      .map((n) => n.trim())
      .filter(Boolean);
    if (names.length === 0) {
      countsMap.set('Ej tilldelad', (countsMap.get('Ej tilldelad') || 0) + 1);
    } else {
      names.forEach((n) => countsMap.set(n, (countsMap.get(n) || 0) + 1));
    }
  });

  const ranked = Array.from(countsMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  const maxCount = Math.max(1, ...ranked.map((r) => r[1]));

  return (
    <div className="ds-panel p-5 flex flex-col justify-between h-full">
      <div className="mb-3">
        <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
          Topp Handläggare
        </h3>
        <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          Antal tilldelade projekt per ansvarig
        </p>
      </div>

      {ranked.length === 0 ? (
        <div className="py-10 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
          Inga tilldelade projekt i nuvarande filter.
        </div>
      ) : (
        <div className="space-y-2 flex-1 flex flex-col justify-center">
          {ranked.map(([name, count]) => {
            const pct = Math.max(6, Math.round((count / maxCount) * 100));
            return (
              <button
                key={name}
                type="button"
                onClick={() => onSelectHandler?.(name)}
                className="w-full text-left group cursor-pointer"
                title={`Filtrera på ${name}`}
              >
                <div className="flex items-center justify-between text-xs mb-0.5">
                  <span
                    className="font-medium truncate max-w-[160px] group-hover:underline"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {name}
                  </span>
                  <span className="font-mono text-[11px] font-bold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                    {count}
                  </span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--ds-surface-3)' }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: '#0ea5e9',
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div
        className="mt-3 pt-2.5 border-t text-[11px]"
        style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
      >
        Klicka på en handläggare för att filtrera projekten
      </div>
    </div>
  );
};
