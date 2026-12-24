import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  FileCode2,
  FileJson,
  Focus,
  Grid,
  Image as ImageIcon,
  ListTree,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../services/api.ts';
import { JsonTableWorkspace } from '../../JsonTableWorkspace.tsx';
import {
  buildJsonGraph,
  collectCollapsibleIdsAtDepth,
  exportGraphToSvg,
  formatJsonString,
  formatPrimitivePreview,
  getJsonValueKind,
  JsonGraphDirection,
  JsonGraphNode,
  JsonValueKind,
  minifyJsonString,
  parseJsonWithLocation,
  searchGraphNodes,
} from '../utils/jsonGraphEngine.ts';

type DbSliceKey =
  | 'all'
  | 'properties'
  | 'occupancies'
  | 'workorders'
  | 'projects'
  | 'purchases'
  | 'keys'
  | 'users'
  | 'guides';

const DB_SLICE_LABELS: Array<{ key: DbSliceKey; label: string }> = [
  { key: 'all', label: 'Hela databasen' },
  { key: 'properties', label: 'Lokaler' },
  { key: 'occupancies', label: 'Verksamheter' },
  { key: 'workorders', label: 'Ärenden' },
  { key: 'projects', label: 'Projekt' },
  { key: 'purchases', label: 'Ekonomi / Inköp' },
  { key: 'keys', label: 'Nycklar' },
  { key: 'guides', label: 'Lathundar' },
  { key: 'users', label: 'Användare' },
];

function kindColor(kind: JsonValueKind): string {
  switch (kind) {
    case 'string':
      return 'var(--ds-ok)';
    case 'number':
      return 'var(--ds-accent)';
    case 'boolean':
      return 'var(--ds-warn)';
    case 'null':
      return 'var(--ds-muted)';
    case 'object':
    case 'array':
      return 'var(--ds-accent)';
  }
}

function resolveCssVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

interface TreeBranchProps {
  label: string;
  value: unknown;
  path: string;
  depth: number;
  searchQuery: string;
  onSelectPath: (path: string, value: unknown) => void;
}

const JsonTreeBranch: React.FC<TreeBranchProps> = ({
  label,
  value,
  path,
  depth,
  searchQuery,
  onSelectPath,
}) => {
  const [open, setOpen] = useState(depth < 2);
  const kind = getJsonValueKind(value);
  const isContainer = kind === 'object' || kind === 'array';
  const q = searchQuery.trim().toLowerCase();
  const isMatch =
    Boolean(q) &&
    (label.toLowerCase().includes(q) ||
      (!isContainer && formatPrimitivePreview(value).toLowerCase().includes(q)));

  if (!isContainer) {
    return (
      <div
        onClick={() => onSelectPath(path, value)}
        className="flex items-baseline gap-2 py-1 px-2 rounded cursor-pointer font-mono text-xs transition-colors"
        style={{
          paddingLeft: `${depth * 16 + 10}px`,
          backgroundColor: isMatch ? 'var(--ds-accent-soft)' : 'transparent',
        }}
      >
        <span className="font-medium shrink-0" style={{ color: 'var(--ds-ink)' }}>
          {label}:
        </span>
        <span className="truncate" style={{ color: kindColor(kind) }}>
          {formatPrimitivePreview(value, 120)}
        </span>
      </div>
    );
  }

  const entries: Array<[string, unknown]> = Array.isArray(value)
    ? value.map((v, i) => [`[${i}]`, v])
    : Object.entries(value as Record<string, unknown>);

  const previewCount = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`;

  return (
    <div>
      <div
        className="flex items-center gap-1.5 py-1 px-2 rounded cursor-pointer font-mono text-xs transition-colors hover:opacity-90"
        style={{
          paddingLeft: `${depth * 16 + 6}px`,
          backgroundColor: isMatch ? 'var(--ds-accent-soft)' : 'transparent',
        }}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
        )}
        <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
          {label}
        </span>
        <span style={{ color: 'var(--ds-muted)' }}>{previewCount}</span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectPath(path, value);
          }}
          className="ml-auto text-[11px] px-1.5 py-0.5 rounded opacity-70 hover:opacity-100 cursor-pointer"
          style={{ color: 'var(--ds-accent)' }}
        >
          Inspektera
        </button>
      </div>
      {open && (
        <div>
          {entries.slice(0, 200).map(([k, v]) => {
            const childPath = Array.isArray(value)
              ? `${path}${k}`
              : /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k)
              ? `${path}.${k}`
              : `${path}[${JSON.stringify(k)}]`;
            return (
              <JsonTreeBranch
                key={childPath}
                label={k}
                value={v}
                path={childPath}
                depth={depth + 1}
                searchQuery={searchQuery}
                onSelectPath={onSelectPath}
              />
            );
          })}
          {entries.length > 200 && (
            <div
              className="py-1 font-mono text-xs"
              style={{ paddingLeft: `${(depth + 1) * 16 + 10}px`, color: 'var(--ds-muted)' }}
            >
              … +{entries.length - 200} fler poster
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const JsonGraphView: React.FC<{ canEditActive?: boolean }> = ({ canEditActive = false }) => {
  const [rawText, setRawText] = useState<string>('');
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [readOnly, setReadOnly] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const [dbSlice, setDbSlice] = useState<DbSliceKey>('all');
  const [loadingDb, setLoadingDb] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<'table' | 'graph' | 'tree'>('table');
  const [showEditor, setShowEditor] = useState(true);
  const [direction, setDirection] = useState<JsonGraphDirection>('RIGHT');
  const [showGrid, setShowGrid] = useState(true);
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [focusStack, setFocusStack] = useState<Array<{ label: string; value: unknown }>>([]);

  // Viewport transform
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 32, y: 32 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Selection & search
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [treeSelected, setTreeSelected] = useState<{ path: string; value: unknown } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseJsonWithLocation(rawText);
  }, [rawText]);

  const activeData = useMemo(() => {
    if (focusStack.length > 0) return focusStack[focusStack.length - 1].value;
    if (parsed && parsed.ok) return parsed.value;
    return undefined;
  }, [parsed, focusStack]);

  const layout = useMemo(() => {
    if (viewMode === 'table' || activeData === undefined) return null;
    return buildJsonGraph(activeData, {
      direction,
      collapsedIds,
      maxNodes: 650,
      maxArrayItems: 60,
    });
  }, [activeData, direction, collapsedIds, viewMode]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, JsonGraphNode>();
    if (layout) {
      for (const n of layout.nodes) m.set(n.id, n);
    }
    return m;
  }, [layout]);

  const matchedIds = useMemo(() => {
    if (!layout || !searchQuery.trim()) return [];
    return searchGraphNodes(layout.nodes, searchQuery);
  }, [layout, searchQuery]);

  const matchedIdSet = useMemo(() => new Set(matchedIds), [matchedIds]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return nodeMap.get(selectedNodeId) ?? null;
  }, [selectedNodeId, nodeMap]);

  const centerOnNode = useCallback(
    (node: JsonGraphNode, targetZoom?: number) => {
      const box = canvasRef.current?.getBoundingClientRect();
      if (!box) return;
      const nextZoom = targetZoom ?? Math.max(0.85, Math.min(1.15, zoom));
      const nextX = box.width / 2 - (node.x + node.width / 2) * nextZoom;
      const nextY = box.height / 2 - (node.y + node.height / 2) * nextZoom;
      setZoom(nextZoom);
      setPan({ x: nextX, y: nextY });
    },
    [zoom]
  );

  const fitToScreen = useCallback(() => {
    if (!layout || layout.nodes.length === 0) return;
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return;
    const pad = 36;
    const scaleX = (box.width - pad * 2) / Math.max(1, layout.width);
    const scaleY = (box.height - pad * 2) / Math.max(1, layout.height);
    const nextZoom = Math.max(0.2, Math.min(1.05, Math.min(scaleX, scaleY)));
    const nextX = Math.max(16, (box.width - layout.width * nextZoom) / 2);
    const nextY = Math.max(16, (box.height - layout.height * nextZoom) / 2);
    setZoom(nextZoom);
    setPan({ x: nextX, y: nextY });
  }, [layout]);

  // Fit graph automatically when loading a new source or switching focus subtree
  useEffect(() => {
    if (layout && layout.nodes.length > 0) {
      const id = window.requestAnimationFrame(() => fitToScreen());
      return () => window.cancelAnimationFrame(id);
    }
    return undefined;
  }, [sourceLabel, focusStack.length, direction]);

  // Reset match index when search changes
  useEffect(() => {
    setActiveMatchIdx(0);
    if (matchedIds.length > 0) {
      const first = nodeMap.get(matchedIds[0]);
      if (first) {
        setSelectedNodeId(first.id);
        centerOnNode(first);
      }
    }
  }, [searchQuery]);

  const handleJumpMatch = (delta: number) => {
    if (matchedIds.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + matchedIds.length) % matchedIds.length;
    setActiveMatchIdx(nextIdx);
    const node = nodeMap.get(matchedIds[nextIdx]);
    if (node) {
      setSelectedNodeId(node.id);
      centerOnNode(node);
    }
  };

  const handleLoadActiveDb = async (slice: DbSliceKey = dbSlice) => {
    setLoadingDb(true);
    setStatusNote(null);
    try {
      const bundle = await api.getPlainBackup();
      const d = (bundle?.data ?? bundle) as Record<string, unknown>;
      let payload: unknown = bundle;
      if (slice !== 'all') {
        if (slice === 'guides') {
          const mc = (d.moduleConfig ?? {}) as Record<string, unknown>;
          payload = { guides: Array.isArray(mc.guides) ? mc.guides : [] };
        } else {
          payload = { [slice]: d[slice] ?? [] };
        }
      }
      const formatted = JSON.stringify(payload, null, 2);
      setRawText(formatted);
      setReadOnly(true);
      setSourceRevision((v) => v + 1);
      setFocusStack([]);
      setSelectedNodeId(null);
      setTreeSelected(null);

      // Auto-collapse level >= 2 for full DB so initial graph is immediately readable
      if (slice === 'all') {
        const initial = buildJsonGraph(payload, { direction });
        setCollapsedIds(collectCollapsibleIdsAtDepth(initial.nodes, 2));
      } else {
        setCollapsedIds(new Set());
      }
      const sliceName = DB_SLICE_LABELS.find((s) => s.key === slice)?.label || slice;
      setSourceLabel(`Aktiv databas · ${sliceName}`);
      setStatusNote(null);
    } catch (err) {
      setStatusNote(
        `Kunde inte läsa aktiv databas: ${err instanceof Error ? err.message : 'okänt fel'}`
      );
    } finally {
      setLoadingDb(false);
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setRawText(text);
      setReadOnly(false);
      setSourceRevision((v) => v + 1);
      setFocusStack([]);
      setSelectedNodeId(null);
      setTreeSelected(null);
      setCollapsedIds(new Set());
      setSourceLabel(file.name);
      setStatusNote(`Öppnade ${file.name} som arbetskopia. Appens databasanslutning ändras inte.`);
    } catch {
      setStatusNote('Kunde inte läsa vald fil.');
    }
  };

  const handleDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(key);
      window.setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      setStatusNote('Kunde inte kopiera till urklipp.');
    }
  };

  const handleDownloadJson = () => {
    if (readOnly || !parsed?.ok) return;
    const blob = new Blob([rawText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sourceLabel && sourceLabel.endsWith('.json') ? sourceLabel.replace(/\.json$/i, '-kopia.json') : 'json-kopia.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const buildCurrentSvgString = (): string | null => {
    if (!layout || layout.nodes.length === 0) return null;
    return exportGraphToSvg(layout, direction, {
      bg: resolveCssVar('--ds-surface-2', '#f6f8fb'),
      surface: resolveCssVar('--ds-surface-solid', '#ffffff'),
      headerBg: resolveCssVar('--ds-table-head-bg', '#edf3f8'),
      border: resolveCssVar('--ds-border', '#cbd5e1'),
      ink: resolveCssVar('--ds-ink', '#0f172a'),
      muted: resolveCssVar('--ds-muted', '#475569'),
      accent: resolveCssVar('--ds-accent', '#005b82'),
      edge: resolveCssVar('--ds-border', '#94a3b8'),
    });
  };

  const handleExportSvg = () => {
    const svg = buildCurrentSvgString();
    if (!svg) return;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'json-graf.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const svg = buildCurrentSvgString();
    if (!svg || !layout) return;
    const img = new window.Image();
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const scale = 2;
      const maxDim = 4096;
      const targetW = Math.min(maxDim, Math.max(400, layout.width) * scale);
      const targetH = Math.min(maxDim, Math.max(300, layout.height) * scale);
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = 'json-graf.png';
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setStatusNote('Kunde inte rendera PNG — prova SVG-export istället.');
    };
    img.src = url;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return;
    const mouseX = e.clientX - box.left;
    const mouseY = e.clientY - box.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.15, Math.min(2.5, zoom * factor));
    const ratio = nextZoom / zoom;
    setPan({
      x: mouseX - (mouseX - pan.x) * ratio,
      y: mouseY - (mouseY - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, textarea, [data-node-card="1"]')) {
      return;
    }
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      dragStartRef.current = null;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  const toggleNodeCollapse = (nodeId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const handleCollapseLevel2 = () => {
    if (!layout) return;
    setCollapsedIds(collectCollapsibleIdsAtDepth(layout.nodes, 1));
  };

  const handleExpandAll = () => {
    setCollapsedIds(new Set());
  };

  const inspectorItem =
    viewMode === 'graph' && selectedNode
      ? {
          title: selectedNode.title,
          path: selectedNode.path,
          value: selectedNode.rawValue,
          childCount: selectedNode.childCount,
          canFocus: selectedNode.kind === 'object' || selectedNode.kind === 'array',
        }
      : viewMode === 'tree' && treeSelected
      ? {
          title: treeSelected.path.split('.').pop() || '$',
          path: treeSelected.path,
          value: treeSelected.value,
          childCount: Array.isArray(treeSelected.value)
            ? treeSelected.value.length
            : treeSelected.value && typeof treeSelected.value === 'object'
            ? Object.keys(treeSelected.value as Record<string, unknown>).length
            : 0,
          canFocus:
            treeSelected.value !== null && typeof treeSelected.value === 'object',
        }
      : null;

  return (
    <div
      className="space-y-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDropFile}
    >
      {/* Top Workspace Header & Controls */}
      <div className="ds-card p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Network className="w-5 h-5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
            <h1 className="text-lg font-bold tracking-tight truncate">JSON-verktyg</h1>
            {sourceLabel && (
              <span className="text-xs truncate hidden sm:inline" style={{ color: 'var(--ds-muted)' }}>
                · {sourceLabel}
              </span>
            )}
          </div>
          <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {layout
              ? `${layout.nodes.length} noder · ${layout.edges.length} kopplingar${
                  layout.truncatedNodes > 0 ? ` · ${layout.truncatedNodes} dolda för prestanda` : ''
                } · 100 % lokal i RAM`
              : 'Välj en tabell för att se innehållet.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Active DB Slice Loader */}
          <div className="inline-flex items-center gap-1.5">
            {viewMode !== 'table' && <select
              aria-label="Välj databasdel att visualisera"
              value={dbSlice}
              onChange={(e) => setDbSlice(e.target.value as DbSliceKey)}
              className="ds-input text-xs py-1 px-2.5 w-auto"
            >
              {DB_SLICE_LABELS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>}
            <button
              type="button"
              disabled={loadingDb}
              onClick={() => void handleLoadActiveDb(viewMode === 'table' ? 'all' : dbSlice)}
              className="ds-btn-primary text-xs px-3 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{loadingDb ? 'Läser…' : 'Ladda aktiv databas'}</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleFileUpload(e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          {viewMode !== 'table' && (
            <IconActionButton action="open"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ds-btn-secondary text-xs px-3 cursor-pointer"
            >
              <Upload aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Öppna JSON-fil</span>
            </IconActionButton>
          )}

          {/* View mode switch */}
          <div className="ds-segmented" role="tablist" aria-label="Visningsläge">
            <button type="button" role="tab" aria-selected={viewMode === 'table'} data-active={viewMode === 'table'} onClick={() => setViewMode('table')} className="ds-segmented-btn text-xs cursor-pointer">
              <Grid className="w-3.5 h-3.5" /><span>Tabell</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'graph'}
              data-active={viewMode === 'graph'}
              onClick={() => setViewMode('graph')}
              className="ds-segmented-btn text-xs cursor-pointer"
            >
              <Network className="w-3.5 h-3.5" />
              <span>Graf</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'tree'}
              data-active={viewMode === 'tree'}
              onClick={() => setViewMode('tree')}
              className="ds-segmented-btn text-xs cursor-pointer"
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>Träd</span>
            </button>
          </div>

          {viewMode !== 'table' && <IconActionButton
            type="button"
            onClick={() => setShowEditor((v) => !v)}
            title={showEditor ? 'Dölj JSON-redigerare' : 'Visa JSON-redigerare'}
            className="ds-btn-secondary ds-icon-btn cursor-pointer"
          >
            {showEditor ? (
              <PanelLeftClose className="w-4 h-4" />
            ) : (
              <PanelLeftOpen className="w-4 h-4" />
            )}
          </IconActionButton>}
        </div>
      </div>

      {/* Subtree Focus Breadcrumb (if zoomed into a branch) */}
      {viewMode !== 'table' && focusStack.length > 0 && (
        <div
          className="ds-card px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
          style={{ borderColor: 'var(--ds-accent-border)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0 font-mono overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setFocusStack([]);
                setCollapsedIds(new Set());
              }}
              className="font-semibold hover:underline cursor-pointer shrink-0"
              style={{ color: 'var(--ds-accent)' }}
            >
              $ (Rot)
            </button>
            {focusStack.map((item, idx) => (
              <React.Fragment key={idx}>
                <span style={{ color: 'var(--ds-muted)' }}>/</span>
                <button
                  type="button"
                  onClick={() => {
                    setFocusStack((prev) => prev.slice(0, idx + 1));
                    setCollapsedIds(new Set());
                  }}
                  className="hover:underline cursor-pointer truncate max-w-[180px]"
                  style={{
                    color: idx === focusStack.length - 1 ? 'var(--ds-ink-strong)' : 'var(--ds-accent)',
                  }}
                >
                  {item.label}
                </button>
              </React.Fragment>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setFocusStack([]);
              setCollapsedIds(new Set());
            }}
            className="text-xs font-semibold hover:underline cursor-pointer shrink-0 whitespace-nowrap"
            style={{ color: 'var(--ds-accent)' }}
          >
            Tillbaka till rot
          </button>
        </div>
      )}

      {statusNote && (
        <div
          className="px-3 py-1.5 text-xs flex items-center justify-between gap-2 rounded-md border"
          style={{
            backgroundColor: 'var(--ds-surface)',
            borderColor: 'var(--ds-border)',
            color: 'var(--ds-muted)',
          }}
        >
          <span>{statusNote}</span>
          <IconActionButton action="close"
            type="button"
            onClick={() => setStatusNote(null)}
            className="cursor-pointer opacity-70 hover:opacity-100"
            aria-label="Stäng meddelande"
          >
            <X className="w-3.5 h-3.5" />
          </IconActionButton>
        </div>
      )}

      {viewMode === 'table' ? (
        <JsonTableWorkspace key={sourceRevision} rawText={rawText} sourceLabel={sourceLabel} readOnly={readOnly}
          saveActiveCell={readOnly && canEditActive ? api.updateAdminTableCell : undefined}
          onRawTextChange={(next, from) => { setRawText(current => from === undefined || from === current ? next : current); setFocusStack([]); }}
          onOpenFile={() => fileInputRef.current?.click()}
          onLoadExample={() => {
            setReadOnly(false);
            setRawText(JSON.stringify({ lokaler: [{ namn: 'Exempelsal A', platser: 12, aktiv: true, detaljer: { våning: 1 } }, { namn: 'Exempelsal B', platser: 6, aktiv: false, detaljer: { våning: 2 } }], occupancies: [{ namn: 'Exempelverksamhet', lokal: 'Exempelsal A' }], notering: null }, null, 2));
            setSourceLabel('exempel.json'); setStatusNote(null); setFocusStack([]); setSourceRevision((v) => v + 1);
          }} />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3" style={{ minHeight: '72vh' }}>
        {/* Left: Live JSON Editor */}
        {showEditor && (
          <div className="lg:col-span-4 xl:col-span-3 ds-workspace-panel flex flex-col min-h-[340px] lg:h-[74vh]">
            <div
              className="px-3 py-2 border-b flex items-center justify-between gap-2"
              style={{
                borderColor: 'var(--ds-border-soft)',
                backgroundColor: 'var(--ds-table-head-bg)',
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <FileJson className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                <span className="text-xs font-bold truncate">JSON-källa</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Formatera JSON"
                  onClick={() => {
                    if (readOnly) return;
                    const f = formatJsonString(rawText);
                    if (f !== null) setRawText(f);
                  }}
                  className="px-2 py-1 text-xs rounded hover:opacity-80 cursor-pointer"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  Formatera
                </button>
                <button
                  type="button"
                  title="Minifiera JSON"
                  onClick={() => {
                    if (readOnly) return;
                    const m = minifyJsonString(rawText);
                    if (m !== null) setRawText(m);
                  }}
                  className="px-2 py-1 text-xs rounded hover:opacity-80 cursor-pointer"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Komprimera
                </button>
              </div>
            </div>

            <textarea
              value={rawText}
              readOnly={readOnly}
              onChange={(e) => {
                if (readOnly) return;
                setRawText(e.target.value);
                setFocusStack([]);
              }}
              spellCheck={false}
              placeholder={'Klistra in JSON här, släpp en .json-fil eller klicka "Ladda aktiv DB"...'}
              aria-label="JSON-redigerare"
              className="flex-1 w-full p-3 font-mono text-xs leading-relaxed resize-none focus:outline-none border-0"
              style={{
                backgroundColor: 'var(--ds-input-bg)',
                color: 'var(--ds-ink)',
              }}
            />

            <div
              className="px-3 py-2 border-t flex items-center justify-between gap-2 text-xs"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <div className="min-w-0 truncate">
                {!rawText.trim() ? (
                  <span style={{ color: 'var(--ds-muted)' }}>Redo för inmatning</span>
                ) : parsed && parsed.ok ? (
                  <span className="font-medium" style={{ color: 'var(--ds-ok)' }}>
                    Giltig JSON · {(rawText.length / 1024).toFixed(1)} KB
                  </span>
                ) : (
                  <span className="font-medium" style={{ color: 'var(--ds-danger)' }}>
                    Syntaxfel
                    {parsed && !parsed.ok && parsed.line ? ` (rad ${parsed.line})` : ''}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <IconActionButton action="copy"
                  type="button"
                  title="Kopiera JSON"
                  disabled={!rawText.trim()}
                  onClick={() => void handleCopy(rawText, 'editor')}
                  className="p-1.5 rounded cursor-pointer disabled:opacity-40"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  {copiedField === 'editor' ? (
                    <Check className="w-3.5 h-3.5" style={{ color: 'var(--ds-ok)' }} />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </IconActionButton>
                <IconActionButton action="export"
                  type="button"
                  title="Spara som ny JSON"
                  disabled={readOnly || !parsed?.ok}
                  onClick={handleDownloadJson}
                  className="p-1.5 rounded cursor-pointer disabled:opacity-40"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  <Download className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton action="clear"
                  type="button"
                  title="Rensa"
                  disabled={!rawText.trim()}
                  onClick={() => {
                    setRawText('');
                    setSourceLabel('');
                    setReadOnly(false);
                    setSourceRevision((v) => v + 1);
                    setFocusStack([]);
                    setSelectedNodeId(null);
                    setTreeSelected(null);
                    setCollapsedIds(new Set());
                  }}
                  className="p-1.5 rounded cursor-pointer disabled:opacity-40"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </IconActionButton>
              </div>
            </div>
          </div>
        )}

        {/* Center/Right: Interactive Graph OR Tree Canvas */}
        <div
          className={`${
            showEditor
              ? inspectorItem
                ? 'lg:col-span-5 xl:col-span-6'
                : 'lg:col-span-8 xl:col-span-9'
              : inspectorItem
              ? 'lg:col-span-9'
              : 'lg:col-span-12'
          } ds-workspace-panel relative flex flex-col min-h-[520px] lg:h-[74vh] overflow-hidden`}
        >
          {/* Canvas Toolbar */}
          <div
            className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 z-10"
            style={{
              borderColor: 'var(--ds-border-soft)',
              backgroundColor: 'var(--ds-table-head-bg)',
            }}
          >
            {/* Search in Graph/Tree */}
            <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm">
              <div className="relative flex-1">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--ds-muted)' }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Sök nyckel, värde eller sökväg..."
                  className="ds-input text-xs pl-8 pr-7 py-1"
                  style={{ minHeight: '28px' }}
                />
                {searchQuery && (
                  <IconActionButton action="clear"
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Rensa sökning"
                    className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    <X className="w-3.5 h-3.5" />
                  </IconActionButton>
                )}
              </div>
              {searchQuery.trim() && viewMode === 'graph' && (
                <div className="flex items-center gap-1 shrink-0 text-xs tabular-nums">
                  <span style={{ color: 'var(--ds-muted)' }}>
                    {matchedIds.length > 0 ? `${activeMatchIdx + 1}/${matchedIds.length}` : '0'}
                  </span>
                  <IconActionButton
                    type="button"
                    disabled={matchedIds.length === 0}
                    onClick={() => handleJumpMatch(-1)}
                    className="p-1 rounded border cursor-pointer disabled:opacity-40"
                    style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface)' }}
                    aria-label="Föregående träff"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </IconActionButton>
                  <IconActionButton
                    type="button"
                    disabled={matchedIds.length === 0}
                    onClick={() => handleJumpMatch(1)}
                    className="p-1 rounded border cursor-pointer disabled:opacity-40"
                    style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface)' }}
                    aria-label="Nästa träff"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </IconActionButton>
                </div>
              )}
            </div>

            {/* Graph Action Buttons */}
            {viewMode === 'graph' && (
              <div className="flex items-center gap-1 flex-wrap">
                <IconActionButton
                  type="button"
                  title={
                    direction === 'RIGHT'
                      ? 'Byt layout till Upp → Ner'
                      : 'Byt layout till Vänster → Höger'
                  }
                  onClick={() => setDirection((d) => (d === 'RIGHT' ? 'DOWN' : 'RIGHT'))}
                  className="ds-btn-secondary text-xs px-2.5 cursor-pointer"
                  style={{ minHeight: '28px' }}
                >
                  {direction === 'RIGHT' ? (
                    <>
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Horisontell</span>
                    </>
                  ) : (
                    <>
                      <ArrowDown className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Vertikal</span>
                    </>
                  )}
                </IconActionButton>

                <IconActionButton
                  type="button"
                  title="Fäll ut alla grenar"
                  disabled={!layout}
                  onClick={handleExpandAll}
                  className="ds-btn-secondary text-xs px-2 cursor-pointer disabled:opacity-40"
                  style={{ minHeight: '28px' }}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton
                  type="button"
                  title="Fäll ihop djupa grenar"
                  disabled={!layout}
                  onClick={handleCollapseLevel2}
                  className="ds-btn-secondary text-xs px-2 cursor-pointer disabled:opacity-40"
                  style={{ minHeight: '28px' }}
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton action="preview"
                  type="button"
                  title="Visa/dölj rutnät"
                  onClick={() => setShowGrid((g) => !g)}
                  className="ds-btn-secondary text-xs px-2 cursor-pointer"
                  style={{
                    minHeight: '28px',
                    borderColor: showGrid ? 'var(--ds-accent)' : undefined,
                  }}
                >
                  <Grid className="w-3.5 h-3.5" />
                </IconActionButton>

                <IconActionButton action="export"
                  type="button"
                  title="Exportera som SVG"
                  disabled={!layout}
                  onClick={handleExportSvg}
                  className="ds-btn-secondary text-xs px-2.5 cursor-pointer disabled:opacity-40"
                  style={{ minHeight: '28px' }}
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  <span>SVG</span>
                </IconActionButton>
                <IconActionButton action="export"
                  type="button"
                  title="Exportera som PNG"
                  disabled={!layout}
                  onClick={handleExportPng}
                  className="ds-btn-secondary text-xs px-2.5 cursor-pointer disabled:opacity-40"
                  style={{ minHeight: '28px' }}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>PNG</span>
                </IconActionButton>
              </div>
            )}
          </div>

          {/* Empty / Error / Graph / Tree Body */}
          {!rawText.trim() ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div
                className="w-12 h-12 rounded-xl border flex items-center justify-center mb-3"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-accent)',
                }}
              >
                <Network className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold">Ingen JSON inläst ännu</h2>
              <p className="text-xs mt-1 max-w-md leading-relaxed" style={{ color: 'var(--ds-muted)' }}>
                Läs in din aktiva lokala databas för att inspektera strukturen visuellt, öppna en
                valfri .json-fil från hårddisken eller klistra in JSON direkt i redigeraren.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => void handleLoadActiveDb(dbSlice)}
                  className="ds-btn-primary text-xs cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Ladda aktiv databas</span>
                </button>
                <IconActionButton action="open"
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ds-btn-secondary text-xs cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Öppna .json-fil</span>
                </IconActionButton>
              </div>
            </div>
          ) : parsed && !parsed.ok ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <p className="text-sm font-bold" style={{ color: 'var(--ds-danger)' }}>
                Ogiltig JSON-syntax
                {parsed.line ? ` på rad ${parsed.line}${parsed.column ? `, kolumn ${parsed.column}` : ''}` : ''}
              </p>
              <p className="text-xs font-mono mt-2 max-w-lg break-words" style={{ color: 'var(--ds-muted)' }}>
                {parsed.message}
              </p>
            </div>
          ) : viewMode === 'tree' ? (
            <div className="flex-1 overflow-auto p-3">
              <JsonTreeBranch
                label="$"
                value={activeData}
                path="$"
                depth={0}
                searchQuery={searchQuery}
                onSelectPath={(path, value) => setTreeSelected({ path, value })}
              />
            </div>
          ) : (
            <div
              ref={canvasRef}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="flex-1 relative overflow-hidden select-none"
              style={{
                cursor: isDragging ? 'grabbing' : 'grab',
                backgroundColor: 'var(--ds-surface-2)',
                backgroundImage: showGrid
                  ? 'radial-gradient(var(--ds-border) 1px, transparent 1px)'
                  : 'none',
                backgroundSize: `${Math.max(12, 20 * zoom)}px ${Math.max(12, 20 * zoom)}px`,
                backgroundPosition: `${pan.x}px ${pan.y}px`,
              }}
            >
              {layout && (
                <div
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: '0 0',
                    width: layout.width,
                    height: layout.height,
                    position: 'relative',
                  }}
                >
                  {/* Bezier Connectors SVG Layer */}
                  <svg
                    width={layout.width}
                    height={layout.height}
                    className="absolute inset-0 pointer-events-none"
                    style={{ overflow: 'visible' }}
                  >
                    {layout.edges.map((edge) => {
                      const from = nodeMap.get(edge.from);
                      const to = nodeMap.get(edge.to);
                      if (!from || !to) return null;
                      const x1 = direction === 'RIGHT' ? from.x + from.width : from.x + from.width / 2;
                      const y1 = direction === 'RIGHT' ? from.y + from.height / 2 : from.y + from.height;
                      const x2 = direction === 'RIGHT' ? to.x : to.x + to.width / 2;
                      const y2 = direction === 'RIGHT' ? to.y + to.height / 2 : to.y;
                      const d =
                        direction === 'RIGHT'
                          ? `M ${x1} ${y1} C ${x1 + (x2 - x1) * 0.52} ${y1}, ${x1 + (x2 - x1) * 0.48} ${y2}, ${x2} ${y2}`
                          : `M ${x1} ${y1} C ${x1} ${y1 + (y2 - y1) * 0.52}, ${x2} ${y1 + (y2 - y1) * 0.48}, ${x2} ${y2}`;
                      const isActiveEdge = selectedNodeId === edge.from || selectedNodeId === edge.to;
                      return (
                        <g key={edge.id}>
                          <path
                            d={d}
                            fill="none"
                            stroke={isActiveEdge ? 'var(--ds-accent)' : 'var(--ds-border)'}
                            strokeWidth={isActiveEdge ? 2 : 1.5}
                          />
                          <circle
                            cx={x2}
                            cy={y2}
                            r={2.8}
                            fill={isActiveEdge ? 'var(--ds-accent)' : 'var(--ds-muted)'}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Node Cards Layer */}
                  {layout.nodes.map((node) => {
                    const isSelected = selectedNodeId === node.id;
                    const isMatched = matchedIdSet.has(node.id);
                    const isFocusedMatch =
                      matchedIds.length > 0 && matchedIds[activeMatchIdx] === node.id;

                    return (
                      <div
                        key={node.id}
                        data-node-card="1"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedNodeId(node.id);
                        }}
                        style={{
                          position: 'absolute',
                          left: node.x,
                          top: node.y,
                          width: node.width,
                          height: node.height,
                          backgroundColor: 'var(--ds-surface-solid)',
                          borderColor: isSelected || isFocusedMatch
                            ? 'var(--ds-accent)'
                            : isMatched
                            ? 'var(--ds-warn)'
                            : 'var(--ds-border)',
                          borderWidth: isSelected || isFocusedMatch ? '2px' : '1px',
                          borderRadius: 'var(--ds-btn-r)',
                          boxShadow: isSelected
                            ? '0 0 0 3px var(--ds-accent-soft)'
                            : 'var(--ds-shadow)',
                        }}
                        className="border overflow-hidden cursor-pointer flex flex-col transition-shadow"
                      >
                        {/* Node Header */}
                        <div
                          className="px-2.5 flex items-center justify-between gap-1.5 border-b shrink-0"
                          style={{
                            height: '30px',
                            backgroundColor: isSelected
                              ? 'var(--ds-accent-soft)'
                              : 'var(--ds-table-head-bg)',
                            borderColor: 'var(--ds-border-soft)',
                          }}
                        >
                          <span
                            className="text-xs font-bold truncate"
                            style={{ color: 'var(--ds-ink-strong)' }}
                            title={node.path}
                          >
                            {node.title}
                          </span>
                          {node.childCount > 0 && (
                            <IconActionButton action="add"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleNodeCollapse(node.id);
                              }}
                              title={node.isCollapsed ? 'Fäll ut gren' : 'Fäll ihop gren'}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer shrink-0"
                              style={{
                                backgroundColor: 'var(--ds-surface)',
                                borderColor: 'var(--ds-border)',
                                color: 'var(--ds-ink)',
                              }}
                            >
                              {node.isCollapsed ? (
                                <>
                                  <Plus className="w-2.5 h-2.5" />
                                  <span>{node.childCount}</span>
                                </>
                              ) : (
                                <Minus className="w-2.5 h-2.5" />
                              )}
                            </IconActionButton>
                          )}
                        </div>

                        {/* Key-Value Rows */}
                        <div className="px-2.5 py-1 flex-1 overflow-hidden font-mono text-[11px] leading-6">
                          {node.rows.map((row, idx) => (
                            <div
                              key={`${row.key}-${idx}`}
                              className="flex items-center justify-between gap-2 truncate"
                              style={{ height: '24px' }}
                            >
                              {row.key && (
                                <span
                                  className="truncate shrink-0 max-w-[48%] font-medium"
                                  style={{ color: 'var(--ds-ink)' }}
                                >
                                  {row.key}
                                </span>
                              )}
                              <span
                                className="truncate ml-auto"
                                style={{ color: kindColor(row.kind) }}
                              >
                                {row.valueText}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Floating Zoom Controls (Bottom-Left) */}
              <div
                className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1 p-1 rounded-md border shadow-sm"
                style={{
                  backgroundColor: 'var(--ds-modal-bg)',
                  borderColor: 'var(--ds-border)',
                  backdropFilter: 'var(--ds-blur)',
                }}
              >
                <IconActionButton
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.15, +(z - 0.15).toFixed(2)))}
                  title="Zooma ut"
                  className="p-1.5 rounded cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </IconActionButton>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  title="Återställ 100 %"
                  className="px-2 py-1 text-xs font-mono tabular-nums cursor-pointer"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <IconActionButton
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2)))}
                  title="Zooma in"
                  className="p-1.5 rounded cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </IconActionButton>
                <span className="w-px h-4 mx-0.5" style={{ backgroundColor: 'var(--ds-border)' }} />
                <button
                  type="button"
                  onClick={fitToScreen}
                  title="Anpassa grafen till skärmen"
                  className="px-2 py-1 text-xs font-medium cursor-pointer hover:opacity-80"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  Anpassa
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Node Detail Inspector */}
        {inspectorItem && (
          <div className="lg:col-span-3 ds-workspace-panel flex flex-col min-h-[280px] lg:h-[74vh]">
            <div
              className="px-3 py-2 border-b flex items-center justify-between gap-2"
              style={{
                borderColor: 'var(--ds-border-soft)',
                backgroundColor: 'var(--ds-table-head-bg)',
              }}
            >
              <span className="text-xs font-bold truncate">{inspectorItem.title}</span>
              <IconActionButton action="close"
                type="button"
                onClick={() => {
                  setSelectedNodeId(null);
                  setTreeSelected(null);
                }}
                aria-label="Stäng inspektör"
                className="p-1 rounded cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </IconActionButton>
            </div>

            <div className="p-3 space-y-3 overflow-auto flex-1">
              {/* JSONPath */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                    JSONPath
                  </span>
                  <IconActionButton action="copy"
                    type="button"
                    onClick={() => void handleCopy(inspectorItem.path, 'path')}
                    className="inline-flex items-center gap-1 text-xs cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {copiedField === 'path' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Kopierad</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kopiera</span>
                      </>
                    )}
                  </IconActionButton>
                </div>
                <div
                  className="px-2.5 py-1.5 rounded border font-mono text-xs break-all"
                  style={{
                    backgroundColor: 'var(--ds-surface-2)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                >
                  {inspectorItem.path}
                </div>
              </div>

              {/* Focus subtree action */}
              {inspectorItem.canFocus && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusStack((prev) => [
                      ...prev,
                      { label: inspectorItem.title, value: inspectorItem.value },
                    ]);
                    setCollapsedIds(new Set());
                    setSelectedNodeId(null);
                  }}
                  className="ds-btn-secondary w-full text-xs cursor-pointer"
                >
                  <Focus className="w-3.5 h-3.5" />
                  <span>Fokusera på denna gren</span>
                </button>
              )}

              {/* Raw Node JSON */}
              <div className="flex-1 flex flex-col min-h-0">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                    Innehåll
                  </span>
                  <IconActionButton action="copy"
                    type="button"
                    onClick={() =>
                      void handleCopy(JSON.stringify(inspectorItem.value, null, 2), 'nodeJson')
                    }
                    className="inline-flex items-center gap-1 text-xs cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {copiedField === 'nodeJson' ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Kopierad</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kopiera JSON</span>
                      </>
                    )}
                  </IconActionButton>
                </div>
                <pre
                  className="p-2.5 rounded border font-mono text-xs overflow-auto max-h-[42vh] whitespace-pre-wrap break-words"
                  style={{
                    backgroundColor: 'var(--ds-surface-2)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                >
                  {JSON.stringify(inspectorItem.value, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};


