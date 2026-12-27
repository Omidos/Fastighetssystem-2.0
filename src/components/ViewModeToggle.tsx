import React, { useEffect, useState } from 'react';
import { LayoutGrid, List, Columns3 } from 'lucide-react';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';

export type ListViewMode = 'list' | 'cards';

const MOBILE_MEDIA_QUERY = '(max-width: 767px)';

function getInitialIsMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

export function useViewMode(
  storageKey: string,
  defaultMode: ListViewMode = 'list'
): [ListViewMode, (next: ListViewMode) => void] {
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(getInitialIsMobileViewport);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(MOBILE_MEDIA_QUERY);
    const update = () => setIsMobileViewport(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const effectiveKey = isMobileViewport ? `${storageKey}:mobile` : storageKey;
  const effectiveDefault: ListViewMode = isMobileViewport ? 'cards' : defaultMode;
  const savedRaw = profile?.viewModes?.[effectiveKey];
  const resolvedFromProfile: ListViewMode =
    savedRaw === 'list' || savedRaw === 'cards' ? savedRaw : effectiveDefault;

  const [mode, setModeState] = useState<ListViewMode>(resolvedFromProfile);

  useEffect(() => {
    setModeState(resolvedFromProfile);
  }, [userId, resolvedFromProfile]);

  const setMode = (next: ListViewMode) => {
    setModeState(next);
    updateProfilePrefs({ viewModes: { [effectiveKey]: next } });
  };

  return [mode, setMode];
}

interface ViewModeToggleProps {
  mode: ListViewMode | 'board';
  onBoard?: () => void;
  onChange: (mode: ListViewMode) => void;
  className?: string;
}

export const ViewModeToggle: React.FC<ViewModeToggleProps> = ({
  mode,
  onBoard,
  onChange,
  className = '',
}) => {
  return (
    <div
      role="group"
      aria-label={onBoard ? 'Projektvy' : 'Växla mellan listvy och kortvy'}
      className={`ds-segmented ${className}`}
    >
      <button
        type="button"
        onClick={() => onChange('list')}
        data-tooltip="Listvy"
        aria-label="Listvy"
        aria-pressed={mode === 'list'}
        data-active={mode === 'list' ? 'true' : 'false'}
        className="ds-segmented-btn ds-segmented-icon ds-no-touch-min cursor-pointer"
      >
        <List className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => onChange('cards')}
        data-tooltip="Kortvy"
        data-tooltip-align="right"
        aria-label="Kortvy"
        aria-pressed={mode === 'cards'}
        data-active={mode === 'cards' ? 'true' : 'false'}
        className="ds-segmented-btn ds-segmented-icon ds-no-touch-min cursor-pointer"
      >
        <LayoutGrid className="w-4 h-4" />
      </button>
      {onBoard && <button type="button" onClick={onBoard}
        aria-pressed={mode === 'board'} data-active={mode === 'board'} title="Kanban"
        className="ds-segmented-btn ds-no-touch-min cursor-pointer">
        <Columns3 className="w-4 h-4" aria-hidden /> Tavla
      </button>}
    </div>
  );
};

export type CardColumnPref = 2 | 3 | 'auto';

export function useCardColumns(
  storageKey: string,
  defaultCols: CardColumnPref = 3
): [CardColumnPref, (next: CardColumnPref) => void] {
  const fullKey = `fastighet:cardCols:${storageKey}`;
  const [cols, setColsState] = useState<CardColumnPref>(() => {
    if (typeof window === 'undefined') return defaultCols;
    try {
      const raw = window.localStorage.getItem(fullKey);
      if (raw === '2') return 2;
      if (raw === '3') return 3;
      if (raw === 'auto') return 'auto';
    } catch {
      // ignore storage errors
    }
    return defaultCols;
  });

  const setCols = (next: CardColumnPref) => {
    setColsState(next);
    try {
      window.localStorage.setItem(fullKey, String(next));
    } catch {
      // ignore storage errors
    }
  };

  return [cols, setCols];
}

export const CardColumnsToggle: React.FC<{
  value: CardColumnPref;
  onChange: (next: CardColumnPref) => void;
  className?: string;
}> = ({ value, onChange, className = '' }) => {
  const options: Array<{ id: CardColumnPref; label: string; title: string }> = [
    { id: 2, label: '2', title: '2 kort per rad' },
    { id: 3, label: '3', title: '3 kort per rad' },
    { id: 'auto', label: 'Auto', title: 'Anpassa antal kort automatiskt efter skärmbredd' },
  ];
  return (
    <div
      role="group"
      aria-label="Antal kort per rad"
      className={`ds-segmented hidden md:inline-flex ${className}`}
    >
      {options.map((opt) => (
        <button
          key={String(opt.id)}
          type="button"
          onClick={() => onChange(opt.id)}
          title={opt.title}
          aria-label={opt.title}
          aria-pressed={value === opt.id}
          data-active={value === opt.id ? 'true' : 'false'}
          className="ds-segmented-btn ds-no-touch-min px-2 text-xs font-semibold tabular-nums cursor-pointer"
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
};

