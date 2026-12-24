import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppUser, WorkOrder } from '../types/index.ts';
import { ROLE_BY_KEY } from '../utils/permissions.ts';
import { Check, ChevronDown, Search, User, X } from 'lucide-react';

interface PersonPickerProps {
  users: AppUser[];
  workorders: WorkOrder[];
  value: string;
  onChange: (name: string) => void;
  disabled?: boolean;
  placeholder?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
  allowCustom?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  className?: string;
}

interface AnchorRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

export const PersonPicker: React.FC<PersonPickerProps> = ({
  users,
  workorders,
  value,
  onChange,
  disabled = false,
  placeholder = 'Välj person...',
  allowEmpty = false,
  emptyLabel = 'Ej tilldelad',
  allowCustom = true,
  compact = false,
  ariaLabel = 'Välj person',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [isMobileSheet, setIsMobileSheet] = useState(false);
  const [mobileMaxHeight, setMobileMaxHeight] = useState<number>(300);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const openCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of workorders) {
      if (w.status === 'Klart' || w.status === 'Stängd') continue;
      const key = (w.assignedTo || '').trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [workorders]);

  const activeUsers = useMemo(
    () =>
      users
        .filter((u) => u.active !== false)
        .map((u) => ({
          user: u,
          openCount: openCounts.get(u.name.trim().toLowerCase()) || 0,
          roleLabel: ROLE_BY_KEY[u.role]?.label || u.role,
        })),
    [users, openCounts]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter(
      ({ user, roleLabel }) =>
        user.name.toLowerCase().includes(q) ||
        (user.title || '').toLowerCase().includes(q) ||
        roleLabel.toLowerCase().includes(q)
    );
  }, [activeUsers, query]);

  const selectedOpenCount = value.trim()
    ? openCounts.get(value.trim().toLowerCase()) ?? null
    : null;

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vv = window.visualViewport;
    const vh = vv ? vv.height : window.innerHeight;
    const mobile = vw < 640;
    setIsMobileSheet(mobile);

    if (mobile) {
      const topOffset = 56;
      const available = Math.max(180, Math.floor(vh - topOffset - 16));
      setMobileMaxHeight(Math.min(340, available));
      setAnchor(null);
      return;
    }

    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 260);
    const clampedLeft = Math.max(8, Math.min(rect.left, vw - menuWidth - 8));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(280, (openUpward ? spaceAbove : spaceBelow) - 48));

    setAnchor((prev) =>
      prev &&
      prev.top === rect.top &&
      prev.bottom === rect.bottom &&
      prev.left === clampedLeft &&
      prev.width === menuWidth &&
      prev.openUpward === openUpward &&
      prev.maxHeight === maxHeight
        ? prev
        : {
            top: rect.top,
            bottom: rect.bottom,
            left: clampedLeft,
            width: menuWidth,
            openUpward,
            maxHeight,
          }
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 30);

    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onReposition = () => updatePosition();

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    window.visualViewport?.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('scroll', onReposition);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      window.visualViewport?.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('scroll', onReposition);
    };
  }, [open, updatePosition]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const trimmedQuery = query.trim();
  const hasExactMatch = activeUsers.some(
    ({ user }) => user.name.toLowerCase() === trimmedQuery.toLowerCase()
  );

  const listItems = (
    <>
      {allowEmpty && (
        <button
          type="button"
          role="option"
          aria-selected={!value}
          onClick={() => handleSelect('')}
          className="w-full px-3 py-2.5 sm:py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
          style={{ color: 'var(--ds-muted)' }}
        >
          <span>{emptyLabel}</span>
          {!value && <Check className="w-3.5 h-3.5 text-teal-600 shrink-0" />}
        </button>
      )}

      {filtered.map(({ user, openCount, roleLabel }) => {
        const isSelected = value.trim().toLowerCase() === user.name.trim().toLowerCase();
        return (
          <button
            key={user.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => handleSelect(user.name)}
            className={`w-full px-3 py-2.5 sm:py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
              isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  color: 'var(--ds-ink)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                {user.initials}
              </span>
              <div className="min-w-0">
                <p className="font-semibold truncate" style={{ color: 'var(--ds-ink)' }}>
                  {user.name}
                </p>
                <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                  {user.title || roleLabel}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className="text-[11px] font-medium px-1.5 py-0.5 rounded tabular-nums"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  color: openCount > 0 ? 'var(--ds-ink)' : 'var(--ds-muted)',
                  border: '1px solid var(--ds-border)',
                }}
              >
                {openCount} öppna
              </span>
              {isSelected && <Check className="w-3.5 h-3.5 text-teal-600" />}
            </div>
          </button>
        );
      })}

      {filtered.length === 0 && !allowCustom && (
        <p className="px-3 py-3 text-xs text-center" style={{ color: 'var(--ds-muted)' }}>
          Ingen person matchar "{query}".
        </p>
      )}

      {allowCustom && trimmedQuery && !hasExactMatch && (
        <button
          type="button"
          onClick={() => handleSelect(trimmedQuery)}
          className="w-full px-3 py-2.5 sm:py-2 text-left text-xs font-medium text-teal-700 hover:bg-teal-50/60 cursor-pointer"
        >
          Använd "{trimmedQuery}"
        </button>
      )}
    </>
  );

  const portalMenu =
    open && typeof document !== 'undefined'
      ? createPortal(
          isMobileSheet ? (
            <div className="fixed inset-0 z-[9999] flex flex-col items-center px-3 pt-14 bg-slate-900/40 backdrop-blur-[2px]">
              <div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel}
                className="ds-create-menu w-full max-w-md rounded-2xl shadow-2xl overflow-hidden flex flex-col"
                style={{
                  backgroundColor: 'var(--ds-surface-solid)',
                  border: '1px solid var(--ds-border)',
                  maxHeight: `${mobileMaxHeight}px`,
                }}
              >
                <div
                  className="px-3 py-2.5 flex items-center justify-between gap-2 shrink-0"
                  style={{ borderBottom: '1px solid var(--ds-border)' }}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} />
                    <input
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Sök person eller roll..."
                      className="w-full text-sm bg-transparent focus:outline-none"
                      style={{ color: 'var(--ds-ink)' }}
                    />
                    {query && (
                      <IconActionButton action="clear"
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Rensa sökning"
                        className="ds-no-touch-min p-1 rounded cursor-pointer"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconActionButton>
                    )}
                  </div>
                  <IconActionButton action="close"
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Stäng"
                    className="ds-no-touch-min w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      color: 'var(--ds-ink)',
                    }}
                  >
                    <X className="w-4 h-4" />
                  </IconActionButton>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
                  {listItems}
                </div>
              </div>
            </div>
          ) : anchor ? (
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel}
              className="ds-create-menu fixed z-[9999] rounded-xl shadow-2xl overflow-hidden flex flex-col"
              style={{
                backgroundColor: 'var(--ds-surface-solid)',
                border: '1px solid var(--ds-border)',
                left: `${anchor.left}px`,
                width: `${anchor.width}px`,
                ...(anchor.openUpward
                  ? { bottom: `${window.innerHeight - anchor.top + 4}px` }
                  : { top: `${anchor.bottom + 4}px` }),
              }}
            >
              <div
                className="p-2 flex items-center gap-1.5 shrink-0"
                style={{ borderBottom: '1px solid var(--ds-border)' }}
              >
                <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Sök person eller roll..."
                  className="w-full text-xs bg-transparent focus:outline-none"
                  style={{ color: 'var(--ds-ink)' }}
                />
                {query && (
                  <IconActionButton action="clear"
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Rensa sökning"
                    className="ds-no-touch-min p-0.5 rounded cursor-pointer"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    <X className="w-3 h-3" />
                  </IconActionButton>
                )}
              </div>

              <div
                className="overflow-y-auto divide-y divide-slate-100"
                style={{ maxHeight: `${anchor.maxHeight}px` }}
              >
                {listItems}
              </div>
            </div>
          ) : null,
          document.body
        )
      : null;

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={ariaLabel} aria-label={ariaLabel}
        onClick={() => {
          if (disabled) return;
          setOpen((v) => !v);
        }}
        className={`w-full flex items-center justify-between gap-2 text-left rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs'
        }`}
        style={{
          backgroundColor: 'var(--ds-surface)',
          color: value ? 'var(--ds-ink)' : 'var(--ds-muted)',
          border: '1px solid var(--ds-border)',
        }}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          <User className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
          <span className="truncate font-medium">{value || placeholder}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {selectedOpenCount !== null && (
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded tabular-nums"
              style={{
                backgroundColor: 'var(--ds-surface-2)',
                color: 'var(--ds-muted)',
                border: '1px solid var(--ds-border)',
              }}
              title={`${selectedOpenCount} öppna ärenden`}
            >
              {selectedOpenCount} öppna
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
            style={{ color: 'var(--ds-muted)' }}
          />
        </span>
      </button>

      {portalMenu}
    </div>
  );
};
