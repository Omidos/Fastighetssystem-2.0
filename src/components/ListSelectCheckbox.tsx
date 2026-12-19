import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export function useListSelection(visibleIds: string[]) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const isSelected = useCallback((id: string) => selectedIds.has(id), [selectedIds]);

  const toggle = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const { allSelected, someSelected } = useMemo(() => {
    if (visibleIds.length === 0) {
      return { allSelected: false, someSelected: false };
    }
    let count = 0;
    for (const id of visibleIds) {
      if (selectedIds.has(id)) count++;
    }
    return {
      allSelected: count === visibleIds.length,
      someSelected: count > 0 && count < visibleIds.length,
    };
  }, [visibleIds, selectedIds]);

  const toggleAll = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const id of visibleIds) next.delete(id);
      } else {
        for (const id of visibleIds) next.add(id);
      }
      return next;
    });
  }, [allSelected, visibleIds]);

  const clear = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  return {
    selectedIds,
    isSelected,
    toggle,
    allSelected,
    someSelected,
    toggleAll,
    clear,
  };
}

interface ListSelectCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
  className?: string;
}

export const ListSelectCheckbox: React.FC<ListSelectCheckboxProps> = ({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel,
  className = '',
}) => {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      aria-label={ariaLabel}
      className={`w-4 h-4 rounded border-[var(--ds-border)] accent-[var(--ds-accent)] cursor-pointer align-middle shrink-0 ${className}`}
    />
  );
};

interface ListSelectThProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  className?: string;
}

export const ListSelectTh: React.FC<ListSelectThProps> = ({
  checked,
  indeterminate = false,
  onChange,
  className = '',
}) => (
  <th
    className={`w-9 py-2.5 pl-3 pr-1 text-center align-middle ${className}`}
    onClick={(e) => e.stopPropagation()}
  >
    <ListSelectCheckbox
      checked={checked}
      indeterminate={indeterminate}
      onChange={onChange}
      ariaLabel="Välj alla"
    />
  </th>
);

interface ListSelectTdProps {
  checked: boolean;
  onChange: () => void;
  className?: string;
}

export const ListSelectTd: React.FC<ListSelectTdProps> = ({
  checked,
  onChange,
  className = '',
}) => (
  <td
    className={`w-9 py-2.5 pl-3 pr-1 text-center align-middle ${className}`}
    onClick={(e) => e.stopPropagation()}
  >
    <ListSelectCheckbox
      checked={checked}
      onChange={onChange}
      ariaLabel="Välj rad"
    />
  </td>
);
