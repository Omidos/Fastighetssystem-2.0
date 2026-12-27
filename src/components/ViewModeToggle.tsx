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

