import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { Download } from 'lucide-react';

export type StandardExportFormat = 'csv' | 'xls' | 'json';

export interface StandardExportSheet {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

const FORMAT_ITEMS: Array<{ id: StandardExportFormat; label: string }> = [
  { id: 'csv', label: 'CSV' },
  { id: 'xls', label: 'XLS' },
  { id: 'json', label: 'JSON' },
];

function escapeCsvCell(val: unknown): string {
  const s = val == null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

/**
 * Systemövergripande 100 % lokal export i webbläsaren (CSV, XLS, JSON).
 * Ingen data skickas till extern server.
 */
export function runStandardLocalExport(options: {
  format: StandardExportFormat;
  fileBaseName: string;
  sheets: StandardExportSheet[];
  jsonPayload?: unknown;
}): string {
  const { format, fileBaseName, sheets, jsonPayload } = options;
  const safeBase = fileBaseName.replace(/\.(csv|xls|xlsx|json)$/i, '');
  const fileName = `${safeBase}.${format}`;

  if (format === 'json') {
    const payload =
      jsonPayload !== undefined
        ? jsonPayload
        : sheets.length === 1
        ? sheets[0].rows.map((row) => {
            const obj: Record<string, unknown> = {};
            sheets[0].headers.forEach((h, i) => {
              obj[h] = row[i] ?? '';
            });
            return obj;
          })
        : Object.fromEntries(
            sheets.map((s) => [
              s.name,
              s.rows.map((row) => {
                const obj: Record<string, unknown> = {};
                s.headers.forEach((h, i) => {
                  obj[h] = row[i] ?? '';
                });
                return obj;
              }),
            ])
          );

    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
      fileName
    );
    return fileName;
  }

  if (format === 'csv') {
    const lines: string[] = [];
    if (sheets.length <= 1) {
      const sheet = sheets[0] || { name: 'Data', headers: [], rows: [] };
      lines.push(sheet.headers.map(escapeCsvCell).join(';'));
      for (const row of sheet.rows) {
        lines.push(row.map(escapeCsvCell).join(';'));
      }
    } else {
      for (let idx = 0; idx < sheets.length; idx++) {
        const s = sheets[idx];
        if (idx > 0) lines.push('');
        lines.push(escapeCsvCell(s.name));
        lines.push(s.headers.map(escapeCsvCell).join(';'));
        for (const row of s.rows) {
          lines.push(row.map(escapeCsvCell).join(';'));
        }
      }
    }
    downloadBlob(
      new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }),
      fileName
    );
    return fileName;
  }

  // XLS (100 % lokalt via SheetJS)
  const wb = XLSX.utils.book_new();
  const safeSheets = sheets.length > 0 ? sheets : [{ name: 'Data', headers: [], rows: [] }];
  const usedNames = new Set<string>();
  for (const sheet of safeSheets) {
    let baseName = sheet.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Blad';
    let uniqueName = baseName;
    let suffix = 2;
    while (usedNames.has(uniqueName)) {
      uniqueName = `${baseName.slice(0, 28)} ${suffix++}`;
    }
    usedNames.add(uniqueName);
    const ws = XLSX.utils.aoa_to_sheet([sheet.headers, ...sheet.rows]);
    XLSX.utils.book_append_sheet(wb, ws, uniqueName);
  }

  try {
    const out = XLSX.write(wb, { bookType: 'biff8', type: 'array' }) as ArrayBuffer;
    downloadBlob(new Blob([out], { type: 'application/vnd.ms-excel' }), fileName);
  } catch {
    const out = XLSX.write(wb, { bookType: 'xlml', type: 'string' }) as string;
    downloadBlob(new Blob([out], { type: 'application/vnd.ms-excel;charset=utf-8;' }), fileName);
  }
  return fileName;
}

export interface StandardExportButtonProps {
  label?: 'Ladda ner' | 'Spara';
  fileBaseName?: string;
  getSheets?: () => StandardExportSheet[];
  jsonPayload?: () => unknown;
  onSelectFormat?: (format: StandardExportFormat) => void;
  onExported?: (fileName: string, format: StandardExportFormat) => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'dark';
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  fullWidth?: boolean;
}

export const StandardExportButton: React.FC<StandardExportButtonProps> = ({
  label = 'Ladda ner',
  fileBaseName = 'export',
  getSheets,
  jsonPayload,
  onSelectFormat,
  onExported,
  disabled = false,
  variant = 'secondary',
  align = 'right',
  direction = 'down',
  fullWidth = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
    openUp: boolean;
  } | null>(null);

  const updateMenuPosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuEl = menuRef.current;
    const measuredWidth = menuEl ? menuEl.offsetWidth : 0;
    const minWidth = Math.max(116, Math.round(rect.width));
    const menuWidth = Math.max(minWidth, measuredWidth);
    const menuHeight = menuEl ? menuEl.offsetHeight : 108;
    const gap = 4;
    const pad = 8;

    const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
    const spaceAbove = rect.top - gap - pad;
    const openUp =
      direction === 'up'
        ? spaceAbove >= menuHeight || spaceAbove >= spaceBelow
        : spaceBelow < menuHeight && spaceAbove > spaceBelow;

    const rawLeft = align === 'left' ? rect.left : rect.right - menuWidth;
    const left = Math.max(pad, Math.min(rawLeft, window.innerWidth - menuWidth - pad));
    const top = openUp
      ? Math.max(pad, rect.top - gap - menuHeight)
      : Math.min(window.innerHeight - menuHeight - pad, rect.bottom + gap);

    setMenuPos((prev) =>
      prev &&
      prev.top === top &&
      prev.left === left &&
      prev.minWidth === minWidth &&
      prev.openUp === openUp
        ? prev
        : { top, left, minWidth, openUp }
    );
  }, [align, direction]);

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos((prev) => (prev === null ? prev : null));
      return;
    }
    updateMenuPosition();
    const raf = window.requestAnimationFrame(updateMenuPosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updateMenuPosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updateMenuPosition]);

  const handleChoose = (fmt: StandardExportFormat) => {
    setOpen(false);
    if (onSelectFormat) {
      onSelectFormat(fmt);
      return;
    }
    const sheets = getSheets ? getSheets() : [];
    const payload = jsonPayload ? jsonPayload() : undefined;
    const fileName = runStandardLocalExport({
      format: fmt,
      fileBaseName,
      sheets,
      jsonPayload: payload,
    });
    onExported?.(fileName, fmt);
  };

  const buttonClass =
    variant === 'dark'
      ? `inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
          fullWidth ? 'w-full' : ''
        }`
      : `${
          variant === 'primary' ? 'ds-btn-primary' : 'ds-btn-secondary'
        } inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
          fullWidth ? 'w-full' : ''
        }`;

  const menuNode =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="fixed z-[9999] py-1 rounded-[var(--ds-btn-r)] border shadow-lg"
            style={{
              top: menuPos ? `${menuPos.top}px` : '-9999px',
              left: menuPos ? `${menuPos.left}px` : '-9999px',
              minWidth: menuPos ? `${menuPos.minWidth}px` : '116px',
              visibility: menuPos ? 'visible' : 'hidden',
              ...(variant === 'dark'
                ? {
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    color: '#f1f5f9',
                  }
                : {
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }),
            }}
          >
            {FORMAT_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                onClick={() => handleChoose(item.id)}
                className={`w-full text-left px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  variant === 'dark' ? 'hover:bg-slate-800' : 'hover:bg-[var(--ds-accent-soft)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative ${fullWidth ? 'w-full' : 'inline-block'}`}>
      <IconActionButton action="export" label={label}
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={buttonClass}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </IconActionButton>

      {menuNode}
    </div>
  );
};
