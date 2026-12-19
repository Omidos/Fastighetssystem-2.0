/**
 * JSON-graf motor (inspirerad av JSON Crack — https://github.com/AykutSarac/jsoncrack.com).
 * Bygger ett interaktivt nod- och kantdiagram helt lokalt i RAM utan externa beroenden.
 */

export type JsonGraphDirection = 'RIGHT' | 'DOWN';

export type JsonValueKind = 'string' | 'number' | 'boolean' | 'null' | 'object' | 'array';

export interface JsonNodeRow {
  key: string;
  valueText: string;
  kind: JsonValueKind;
}

export interface JsonGraphNode {
  id: string;
  path: string;
  title: string;
  kind: 'object' | 'array' | 'primitive';
  rows: JsonNodeRow[];
  depth: number;
  parentId: string | null;
  childCount: number;
  isCollapsed: boolean;
  truncatedChildren?: number;
  rawValue: unknown;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface JsonGraphEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface JsonGraphLayout {
  nodes: JsonGraphNode[];
  edges: JsonGraphEdge[];
  width: number;
  height: number;
  totalParsedNodes: number;
  truncatedNodes: number;
}

export interface BuildJsonGraphOptions {
  direction?: JsonGraphDirection;
  collapsedIds?: ReadonlySet<string>;
  maxNodes?: number;
  maxArrayItems?: number;
}

export interface JsonParseResult {
  ok: true;
  value: unknown;
}

export interface JsonParseError {
  ok: false;
  message: string;
  line?: number;
  column?: number;
}

const DEFAULT_MAX_NODES = 650;
const DEFAULT_MAX_ARRAY_ITEMS = 60;
const MIN_NODE_WIDTH = 176;
const MAX_NODE_WIDTH = 340;
const HEADER_HEIGHT = 30;
const ROW_HEIGHT = 24;
const NODE_PADDING_Y = 8;
const CHAR_WIDTH_PX = 7.4;

export function getJsonValueKind(val: unknown): JsonValueKind {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  const t = typeof val;
  if (t === 'string') return 'string';
  if (t === 'number') return 'number';
  if (t === 'boolean') return 'boolean';
  return 'object';
}

export function formatPrimitivePreview(val: unknown, maxLen = 46): string {
  if (val === null) return 'null';
  if (typeof val === 'string') {
    const clean = val.replace(/\s+/g, ' ');
    const clipped = clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
    return `"${clipped}"`;
  }
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (Array.isArray(val)) return `[${val.length}]`;
  if (typeof val === 'object') return `{${Object.keys(val as Record<string, unknown>).length}}`;
  return String(val);
}

export function parseJsonWithLocation(text: string): JsonParseResult | JsonParseError {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, message: 'Tom JSON-text.' };
  }
  try {
    return { ok: true, value: JSON.parse(trimmed) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ogiltig JSON-syntax';
    let line: number | undefined;
    let column: number | undefined;

    const lineColMatch = msg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (lineColMatch) {
      line = Number(lineColMatch[1]);
      column = Number(lineColMatch[2]);
    } else {
      const posMatch = msg.match(/position\s+(\d+)/i);
      if (posMatch) {
        const pos = Number(posMatch[1]);
        const upTo = trimmed.slice(0, pos);
        const lines = upTo.split('\n');
        line = lines.length;
        column = lines[lines.length - 1].length + 1;
      }
    }
    return { ok: false, message: msg, line, column };
  }
}

export function formatJsonString(text: string, spaces = 2): string | null {
  const parsed = parseJsonWithLocation(text);
  if (!parsed.ok) return null;
  return JSON.stringify(parsed.value, null, spaces);
}

export function minifyJsonString(text: string): string | null {
  const parsed = parseJsonWithLocation(text);
  if (!parsed.ok) return null;
  return JSON.stringify(parsed.value);
}

interface InternalTreeNode {
  node: JsonGraphNode;
  edgeLabel: string;
  children: InternalTreeNode[];
  subtreeBreadth: number;
}

function measureNode(title: string, rows: JsonNodeRow[], hasHeader: boolean): { width: number; height: number } {
  let maxChars = title.length + 6;
  for (const r of rows) {
    const lineChars = (r.key ? r.key.length + 2 : 0) + r.valueText.length;
    if (lineChars > maxChars) maxChars = lineChars;
  }
  const width = Math.max(MIN_NODE_WIDTH, Math.min(MAX_NODE_WIDTH, Math.round(maxChars * CHAR_WIDTH_PX + 34)));
  const rowsHeight = Math.max(1, rows.length) * ROW_HEIGHT;
  const height = (hasHeader ? HEADER_HEIGHT : 0) + rowsHeight + NODE_PADDING_Y;
  return { width, height };
}

function formatPathSegment(parentPath: string, key: string | number): string {
  if (typeof key === 'number') return `${parentPath}[${key}]`;
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return `${parentPath}.${key}`;
  return `${parentPath}[${JSON.stringify(key)}]`;
}

export function buildJsonGraph(data: unknown, options: BuildJsonGraphOptions = {}): JsonGraphLayout {
  const direction: JsonGraphDirection = options.direction ?? 'RIGHT';
  const collapsedIds = options.collapsedIds ?? new Set<string>();
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  const maxArrayItems = options.maxArrayItems ?? DEFAULT_MAX_ARRAY_ITEMS;

  let totalCreated = 0;
  let truncatedNodes = 0;

  function buildTree(
    value: unknown,
    id: string,
    path: string,
    title: string,
    edgeLabel: string,
    depth: number,
    parentId: string | null
  ): InternalTreeNode | null {
    if (totalCreated >= maxNodes) {
      truncatedNodes += 1;
      return null;
    }
    totalCreated += 1;

    const kind = getJsonValueKind(value);
    const isCollapsed = collapsedIds.has(id);

    if (kind === 'object' && value !== null && !Array.isArray(value)) {
      const entries = Object.entries(value as Record<string, unknown>);
      const rows: JsonNodeRow[] = [];
      const childEntries: Array<{ key: string; val: unknown }> = [];

      for (const [k, v] of entries) {
        const vk = getJsonValueKind(v);
        if (vk === 'object' || vk === 'array') {
          childEntries.push({ key: k, val: v });
          rows.push({
            key: k,
            valueText: formatPrimitivePreview(v),
            kind: vk,
          });
        } else {
          rows.push({
            key: k,
            valueText: formatPrimitivePreview(v),
            kind: vk,
          });
        }
      }

      if (rows.length === 0) {
        rows.push({ key: '', valueText: '{} (tomt objekt)', kind: 'null' });
      }

      const hasHeader = Boolean(title) || childEntries.length > 0;
      const { width, height } = measureNode(title || '{}', rows, hasHeader);
      const node: JsonGraphNode = {
        id,
        path,
        title: title || 'Rotobjekt',
        kind: 'object',
        rows,
        depth,
        parentId,
        childCount: childEntries.length,
        isCollapsed,
        rawValue: value,
        x: 0,
        y: 0,
        width,
        height,
      };

      const children: InternalTreeNode[] = [];
      if (!isCollapsed) {
        for (const child of childEntries) {
          const childPath = formatPathSegment(path, child.key);
          const childId = childPath;
          const childTitle = Array.isArray(child.val)
            ? `${child.key} [${child.val.length}]`
            : child.key;
          const built = buildTree(child.val, childId, childPath, childTitle, child.key, depth + 1, id);
          if (built) children.push(built);
          else node.truncatedChildren = (node.truncatedChildren || 0) + 1;
        }
      }

      return { node, edgeLabel, children, subtreeBreadth: 0 };
    }

    if (kind === 'array' && Array.isArray(value)) {
      const items = value as unknown[];
      const allPrimitive = items.every((item) => {
        const ik = getJsonValueKind(item);
        return ik !== 'object' && ik !== 'array';
      });

      if (allPrimitive) {
        const previewLimit = Math.min(items.length, 24);
        const rows: JsonNodeRow[] = items.slice(0, previewLimit).map((item, idx) => ({
          key: `[${idx}]`,
          valueText: formatPrimitivePreview(item),
          kind: getJsonValueKind(item),
        }));
        if (items.length === 0) {
          rows.push({ key: '', valueText: '[] (tom lista)', kind: 'null' });
        } else if (items.length > previewLimit) {
          rows.push({
            key: '…',
            valueText: `+${items.length - previewLimit} fler värden`,
            kind: 'null',
          });
        }
        const { width, height } = measureNode(title || `[${items.length}]`, rows, true);
        const node: JsonGraphNode = {
          id,
          path,
          title: title || `Lista [${items.length}]`,
          kind: 'array',
          rows,
          depth,
          parentId,
          childCount: 0,
          isCollapsed: false,
          rawValue: value,
          x: 0,
          y: 0,
          width,
          height,
        };
        return { node, edgeLabel, children: [], subtreeBreadth: 0 };
      }

      // Array containing nested objects/arrays -> branch container node
      const rows: JsonNodeRow[] = [
        {
          key: 'poster',
          valueText: `${items.length} st`,
          kind: 'number',
        },
      ];
      const { width, height } = measureNode(title || `Lista [${items.length}]`, rows, true);
      const node: JsonGraphNode = {
        id,
        path,
        title: title || `Lista [${items.length}]`,
        kind: 'array',
        rows,
        depth,
        parentId,
        childCount: items.length,
        isCollapsed,
        rawValue: value,
        x: 0,
        y: 0,
        width,
        height,
      };

      const children: InternalTreeNode[] = [];
      if (!isCollapsed) {
        const limit = Math.min(items.length, maxArrayItems);
        for (let i = 0; i < limit; i++) {
          const item = items[i];
          const childPath = formatPathSegment(path, i);
          const itemLabel = resolveItemHeading(item, i);
          const built = buildTree(item, childPath, childPath, itemLabel, `[${i}]`, depth + 1, id);
          if (built) children.push(built);
          else node.truncatedChildren = (node.truncatedChildren || 0) + 1;
        }
        if (items.length > limit) {
          const remaining = items.length - limit;
          truncatedNodes += remaining;
          node.truncatedChildren = (node.truncatedChildren || 0) + remaining;
        }
      }

      return { node, edgeLabel, children, subtreeBreadth: 0 };
    }

    // Primitive root or item
    const rows: JsonNodeRow[] = [
      {
        key: '',
        valueText: formatPrimitivePreview(value, 64),
        kind,
      },
    ];
    const { width, height } = measureNode(title || 'Värde', rows, Boolean(title));
    const node: JsonGraphNode = {
      id,
      path,
      title: title || 'Värde',
      kind: 'primitive',
      rows,
      depth,
      parentId,
      childCount: 0,
      isCollapsed: false,
      rawValue: value,
      x: 0,
      y: 0,
      width,
      height,
    };
    return { node, edgeLabel, children: [], subtreeBreadth: 0 };
  }

  const rootTitle = Array.isArray(data)
    ? `Rotlista [${data.length}]`
    : data !== null && typeof data === 'object'
    ? 'Rot'
    : 'Värde';

  const root = buildTree(data, '$', '$', rootTitle, '', 0, null);
  if (!root) {
    return { nodes: [], edges: [], width: 0, height: 0, totalParsedNodes: 0, truncatedNodes: 0 };
  }

  // Compute layered widths/heights per depth and subtree breadths
  const GAP_CROSS = direction === 'RIGHT' ? 22 : 28;
  const GAP_MAIN = direction === 'RIGHT' ? 76 : 64;
  const PADDING = 48;

  const depthMaxMain = new Map<number, number>();
  function measureDepths(t: InternalTreeNode): void {
    const mainDim = direction === 'RIGHT' ? t.node.width : t.node.height;
    const prev = depthMaxMain.get(t.node.depth) ?? 0;
    if (mainDim > prev) depthMaxMain.set(t.node.depth, mainDim);
    for (const c of t.children) measureDepths(c);
  }
  measureDepths(root);

  const depthOffsets = new Map<number, number>();
  let acc = PADDING;
  const maxDepth = Math.max(0, ...Array.from(depthMaxMain.keys()));
  for (let d = 0; d <= maxDepth; d++) {
    depthOffsets.set(d, acc);
    acc += (depthMaxMain.get(d) ?? MIN_NODE_WIDTH) + GAP_MAIN;
  }

  function computeBreadth(t: InternalTreeNode): number {
    const selfCross = direction === 'RIGHT' ? t.node.height : t.node.width;
    if (t.children.length === 0) {
      t.subtreeBreadth = selfCross;
      return selfCross;
    }
    let childrenSum = 0;
    for (let i = 0; i < t.children.length; i++) {
      if (i > 0) childrenSum += GAP_CROSS;
      childrenSum += computeBreadth(t.children[i]);
    }
    t.subtreeBreadth = Math.max(selfCross, childrenSum);
    return t.subtreeBreadth;
  }
  computeBreadth(root);

  const nodes: JsonGraphNode[] = [];
  const edges: JsonGraphEdge[] = [];

  function assignCoords(t: InternalTreeNode, crossStart: number): void {
    const mainPos = depthOffsets.get(t.node.depth) ?? PADDING;
    const selfCross = direction === 'RIGHT' ? t.node.height : t.node.width;
    const crossCenter = crossStart + (t.subtreeBreadth - selfCross) / 2;

    if (direction === 'RIGHT') {
      t.node.x = mainPos;
      t.node.y = crossCenter;
    } else {
      t.node.x = crossCenter;
      t.node.y = mainPos;
    }

    nodes.push(t.node);

    let childCross = crossStart;
    if (t.children.length > 0) {
      const totalChildrenBreadth =
        t.children.reduce((sum, c) => sum + c.subtreeBreadth, 0) +
        GAP_CROSS * (t.children.length - 1);
      if (totalChildrenBreadth < t.subtreeBreadth) {
        childCross += (t.subtreeBreadth - totalChildrenBreadth) / 2;
      }
      for (const c of t.children) {
        edges.push({
          id: `${t.node.id}->${c.node.id}`,
          from: t.node.id,
          to: c.node.id,
          label: c.edgeLabel,
        });
        assignCoords(c, childCross);
        childCross += c.subtreeBreadth + GAP_CROSS;
      }
    }
  }

  assignCoords(root, PADDING);

  let maxX = 0;
  let maxY = 0;
  for (const n of nodes) {
    if (n.x + n.width > maxX) maxX = n.x + n.width;
    if (n.y + n.height > maxY) maxY = n.y + n.height;
  }

  return {
    nodes,
    edges,
    width: Math.ceil(maxX + PADDING),
    height: Math.ceil(maxY + PADDING),
    totalParsedNodes: totalCreated,
    truncatedNodes,
  };
}

function resolveItemHeading(item: unknown, index: number): string {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const rec = item as Record<string, unknown>;
    const candidate = rec.name ?? rec.title ?? rec.address ?? rec.caseNo ?? rec.id;
    if (typeof candidate === 'string' && candidate.trim()) {
      const clean = candidate.trim();
      return `#${index} ${clean.length > 26 ? `${clean.slice(0, 25)}…` : clean}`;
    }
  }
  return `[${index}]`;
}

export function searchGraphNodes(nodes: JsonGraphNode[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: string[] = [];
  for (const n of nodes) {
    if (
      n.title.toLowerCase().includes(q) ||
      n.path.toLowerCase().includes(q) ||
      n.rows.some((r) => r.key.toLowerCase().includes(q) || r.valueText.toLowerCase().includes(q))
    ) {
      matches.push(n.id);
    }
  }
  return matches;
}

export function collectCollapsibleIdsAtDepth(nodes: JsonGraphNode[], minDepth: number): Set<string> {
  const out = new Set<string>();
  for (const n of nodes) {
    if (n.childCount > 0 && n.depth >= minDepth) {
      out.add(n.id);
    }
  }
  return out;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ExportSvgTheme {
  bg: string;
  surface: string;
  headerBg: string;
  border: string;
  ink: string;
  muted: string;
  accent: string;
  edge: string;
}

export function exportGraphToSvg(
  layout: JsonGraphLayout,
  direction: JsonGraphDirection,
  theme: ExportSvgTheme
): string {
  const nodeMap = new Map(layout.nodes.map((n) => [n.id, n]));
  const w = Math.max(400, layout.width);
  const h = Math.max(300, layout.height);

  const edgePaths = layout.edges
    .map((e) => {
      const from = nodeMap.get(e.from);
      const to = nodeMap.get(e.to);
      if (!from || !to) return '';
      const x1 = direction === 'RIGHT' ? from.x + from.width : from.x + from.width / 2;
      const y1 = direction === 'RIGHT' ? from.y + from.height / 2 : from.y + from.height;
      const x2 = direction === 'RIGHT' ? to.x : to.x + to.width / 2;
      const y2 = direction === 'RIGHT' ? to.y + to.height / 2 : to.y;
      const d =
        direction === 'RIGHT'
          ? `M ${x1} ${y1} C ${x1 + (x2 - x1) * 0.5} ${y1}, ${x1 + (x2 - x1) * 0.5} ${y2}, ${x2} ${y2}`
          : `M ${x1} ${y1} C ${x1} ${y1 + (y2 - y1) * 0.5}, ${x2} ${y1 + (y2 - y1) * 0.5}, ${x2} ${y2}`;
      return `<path d="${d}" fill="none" stroke="${escapeXml(theme.edge)}" stroke-width="1.5" />`;
    })
    .join('\n');

  const nodeMarkup = layout.nodes
    .map((n) => {
      const hasHeader = Boolean(n.title);
      const headerSvg = hasHeader
        ? `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${HEADER_HEIGHT}" rx="6" fill="${escapeXml(theme.headerBg)}" />
           <text x="${n.x + 10}" y="${n.y + 19}" font-family="system-ui, sans-serif" font-size="11.5" font-weight="700" fill="${escapeXml(theme.ink)}">${escapeXml(n.title)}</text>`
        : '';
      const rowsSvg = n.rows
        .map((r, idx) => {
          const ry = n.y + (hasHeader ? HEADER_HEIGHT : 4) + idx * ROW_HEIGHT + 16;
          const label = r.key ? `${r.key}: ${r.valueText}` : r.valueText;
          const clipped = label.length > 44 ? `${label.slice(0, 43)}…` : label;
          return `<text x="${n.x + 10}" y="${ry}" font-family="ui-monospace, monospace" font-size="11" fill="${escapeXml(r.kind === 'object' || r.kind === 'array' ? theme.accent : theme.muted)}">${escapeXml(clipped)}</text>`;
        })
        .join('\n');
      return `<g>
        <rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="6" fill="${escapeXml(theme.surface)}" stroke="${escapeXml(theme.border)}" stroke-width="1" />
        ${headerSvg}
        ${rowsSvg}
      </g>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="100%" height="100%" fill="${escapeXml(theme.bg)}" />
  ${edgePaths}
  ${nodeMarkup}
</svg>`;
}
