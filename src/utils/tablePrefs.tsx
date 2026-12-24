import { IconActionButton } from '../components/IconActionButton';
import React, { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { useUserPrefs } from './userPrefsContext.tsx';

const SV_COLLATOR = new Intl.Collator('sv', { numeric: true, sensitivity: 'base' });

export interface TableColumnDef<T> {
  key: string;
  label: string;
  headerLabel?: string;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  sortValue?: (row: T) => string | number | boolean | null | undefined;
  render: (row: T) => React.ReactNode;
  thClassName?: string;
  tdClassName?: string;
  fixedFirst?: boolean;
}

export function useTablePrefs<T>(
  tableId: string,
  baseColumns: TableColumnDef<T>[],
  rows: T[],
  defaultSort?: { key: string; dir?: 1 | -1 }
) {
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const profileOrder = profile?.tableColOrders?.[tableId];
  const resolvedProfileOrder = Array.isArray(profileOrder) ? profileOrder : null;

  const [colOrder, setColOrder] = useState<string[] | null>(resolvedProfileOrder);
  const [sortKey, setSortKey] = useState<string | null>(defaultSort?.key ?? null);
  const [sortDir, setSortDir] = useState<1 | -1>(defaultSort?.dir ?? 1);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);

  useEffect(() => {
    setColOrder(resolvedProfileOrder);
  }, [userId, resolvedProfileOrder]);

  const orderedCols = useMemo(() => {
    if (!colOrder) return baseColumns;
    const pos = (k: string) => {
      const i = colOrder.indexOf(k);
      return i < 0 ? 1000 + baseColumns.findIndex((c) => c.key === k) : i;
    };
    return [...baseColumns].sort((a, b) => {
      if (a.fixedFirst && !b.fixedFirst) return -1;
      if (!a.fixedFirst && b.fixedFirst) return 1;
      return pos(a.key) - pos(b.key);
    });
  }, [baseColumns, colOrder]);

  const baseColsRef = useRef(baseColumns);
  baseColsRef.current = baseColumns;
  const hasSortCol = Boolean(sortKey && baseColumns.some((c) => c.key === sortKey));

  const sortedRows = useMemo(() => {
    if (!sortKey || !hasSortCol) return rows;
    const col = baseColsRef.current.find((c) => c.key === sortKey);
    if (!col) return rows;
    const getVal = col.sortValue || ((r: T) => (r as Record<string, unknown>)[sortKey] as string | number);
    const keyed = rows.map((row) => ({ row, val: getVal(row) ?? '' }));
    keyed.sort((a, b) => {
      const x = a.val;
      const y = b.val;
      if (typeof x === 'number' && typeof y === 'number') {
        return (x - y) * sortDir;
      }
      if (typeof x === 'string' && typeof y === 'string') {
        return SV_COLLATOR.compare(x, y) * sortDir;
      }
      return (x > y ? 1 : x < y ? -1 : 0) * sortDir;
    });
    return keyed.map((k) => k.row);
  }, [rows, sortKey, sortDir, hasSortCol]);

  const toggleSort = useCallback(
    (key: string) => {
      const col = baseColumns.find((c) => c.key === key);
      if (!col || col.sortable === false || !col.label) return;
      if (sortKey === key) {
        setSortDir((d) => (d === 1 ? -1 : 1));
      } else {
        setSortKey(key);
        setSortDir(1);
      }
    },
    [baseColumns, sortKey]
  );

  const moveColumn = useCallback(
    (fromKey: string, toKey: string) => {
      if (!fromKey || !toKey || fromKey === toKey) return;
      const movableKeys = orderedCols.filter((c) => !c.fixedFirst).map((c) => c.key);
      const fromIdx = movableKeys.indexOf(fromKey);
      const toIdx = movableKeys.indexOf(toKey);
      if (fromIdx < 0 || toIdx < 0) return;
      const next = [...movableKeys];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      setColOrder(next);
      updateProfilePrefs({ tableColOrders: { [tableId]: next } });
    },
    [orderedCols, tableId, updateProfilePrefs]
  );

  const resetColOrder = useCallback(() => {
    setColOrder(null);
    updateProfilePrefs({ tableColOrders: { [tableId]: null } });
  }, [tableId, updateProfilePrefs]);

  const getHeaderProps = useCallback(
    (col: TableColumnDef<T>) => {
      const canDrag = !col.fixedFirst && Boolean(col.label);
      const canSort = col.sortable !== false && Boolean(col.label);
      const isSorted = sortKey === col.key;
      const isDragOver = dragOverKey === col.key && dragKey !== col.key;

      return {
        draggable: canDrag,
        title: canSort && canDrag
          ? 'Klicka för att sortera. Dra rubriken för att flytta kolumnen.'
          : canSort
          ? 'Klicka för att sortera'
          : undefined,
        'aria-sort': isSorted ? (sortDir > 0 ? ('ascending' as const) : ('descending' as const)) : undefined,
        onClick: () => {
          if (canSort) toggleSort(col.key);
        },
        onDragStart: canDrag
          ? (e: React.DragEvent<HTMLTableCellElement>) => {
              setDragKey(col.key);
              try {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', col.key);
              } catch {
                // Ignore
              }
            }
          : undefined,
        onDragOver: canDrag
          ? (e: React.DragEvent<HTMLTableCellElement>) => {
              if (!dragKey || dragKey === col.key) return;
              e.preventDefault();
              setDragOverKey(col.key);
            }
          : undefined,
        onDragLeave: canDrag
          ? () => {
              if (dragOverKey === col.key) setDragOverKey(null);
            }
          : undefined,
        onDrop: canDrag
          ? (e: React.DragEvent<HTMLTableCellElement>) => {
              e.preventDefault();
              const src = dragKey || (() => {
                try {
                  return e.dataTransfer.getData('text/plain');
                } catch {
                  return '';
                }
              })();
              setDragKey(null);
              setDragOverKey(null);
              if (src && src !== col.key) {
                moveColumn(src, col.key);
              }
            }
          : undefined,
        onDragEnd: () => {
          setDragKey(null);
          setDragOverKey(null);
        },
        isSorted,
        sortDir,
        isDragOver,
        canSort,
        canDrag,
      };
    },
    [sortKey, sortDir, dragKey, dragOverKey, toggleSort, moveColumn]
  );

  return {
    orderedCols,
    sortedRows,
    sortKey,
    sortDir,
    isReordered: colOrder !== null,
    toggleSort,
    resetColOrder,
    getHeaderProps,
  };
}

export function SortableHeaderContent({
  label,
  isSorted,
  sortDir,
  canSort,
  canDrag,
}: {
  label: string;
  isSorted: boolean;
  sortDir: 1 | -1;
  canSort: boolean;
  canDrag: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1 select-none">
      {canDrag && (
        <GripVertical className="w-3 h-3 opacity-30 group-hover:opacity-70 transition-opacity shrink-0" />
      )}
      <span>{label}</span>
      {canSort && isSorted && (
        sortDir > 0 ? (
          <ArrowUp className="w-3 h-3 text-teal-600 shrink-0" />
        ) : (
          <ArrowDown className="w-3 h-3 text-teal-600 shrink-0" />
        )
      )}
    </span>
  );
}

export function ResetColumnOrderButton({
  visible,
  onReset,
}: {
  visible: boolean;
  onReset: () => void;
}) {
  if (!visible) return null;
  return (
    <IconActionButton action="reset"
      type="button"
      onClick={onReset}
      data-tooltip="Återställ kolumnordning"
      aria-label="Återställ kolumnordning"
      className="ds-btn-accent ds-icon-btn cursor-pointer"
    >
      <RotateCcw className="w-4 h-4" />
    </IconActionButton>
  );
}
