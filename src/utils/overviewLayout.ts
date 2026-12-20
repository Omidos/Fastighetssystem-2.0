import type { UserDashPrefs } from '../types/index.ts';

export const OVERVIEW_LABELS = {
  news: 'Nyheter',
  todo: 'Att göra',
  workorders: 'Mina ärenden',
  projects: 'Mina projekt',
  fastighetshjalpen: 'Fastighetshjälpen',
  ramImport: 'Egen data (demo)',
} as const;
export type OverviewCard = keyof typeof OVERVIEW_LABELS;
export type OverviewColumn = 'left' | 'right';
export const OVERVIEW_SIZES = ['small', 'medium', 'tall'] as const;
export type OverviewSize = typeof OVERVIEW_SIZES[number];
export type OverviewDropTarget = { column: OverviewColumn; anchor?: OverviewCard; after?: boolean };
// Widgetregister: översikten består ENDAST av dessa widgets. Ny widget =
// ny post här + en ds-workspace-panel i DashboardOverview.panels (Record
// tvingar fram den). Samma design/funktion för alla: visa/dölj, flytta
// mellan kolumner, storlek S/M/L. Inget får klistras fast i en annan
// widget eller läggas som banner ovanför översikten. Fastighetshjälpen och
// DB-import (RAM, demo) bor i Verktyg och kan väljas till som frivilliga
// widgets (avstängda som standard) — aldrig som banners.
export const OVERVIEW_CARDS: OverviewCard[] = ['news', 'todo', 'workorders', 'projects', 'fastighetshjalpen', 'ramImport'];
// Frivilliga widgets: avstängda som standard, användaren väljer själv till
// dem i Anpassa. Inga banners — bara data/widgets med samma design.
export const OVERVIEW_OPTIONAL_CARDS: OverviewCard[] = ['fastighetshjalpen', 'ramImport'];
const defaults = OVERVIEW_CARDS;
const defaultColumns: Record<OverviewCard, OverviewColumn> = {
  news: 'left', todo: 'right', workorders: 'left', projects: 'right', fastighetshjalpen: 'right', ramImport: 'right',
};
type Layout = { order: OverviewCard[]; hidden: OverviewCard[]; columns: Record<OverviewCard, OverviewColumn>; sizes: Record<OverviewCard, OverviewSize> };
const legacy: Record<string, OverviewCard> = { tasks: 'todo', myWorkorders: 'workorders', myProjects: 'projects' };
function cards(values?: string[]) {
  return [...new Set((Array.isArray(values) ? values : []).map((v) =>
    Object.hasOwn(OVERVIEW_LABELS, v) ? v as OverviewCard : Object.hasOwn(legacy, v) ? legacy[v] : undefined
  ).filter((v): v is OverviewCard => v !== undefined))];
}
export function normalizeOverview(prefs?: UserDashPrefs): Layout {
  const order = cards(prefs?.order);
  const columns = { ...defaultColumns };
  const sizes: Layout['sizes'] = { news: 'medium', todo: 'medium', workorders: 'medium', projects: 'medium', fastighetshjalpen: 'medium', ramImport: 'small' };
  for (const card of defaults) {
    const saved = prefs?.columns?.[card];
    if (saved === 'left' || saved === 'right') columns[card] = saved;
    const oldKey = Object.keys(legacy).find((key) => legacy[key] === card);
    const resolved = prefs?.sizes?.[card] ?? (oldKey ? prefs?.sizes?.[oldKey] : undefined);
    if (resolved === 'small' || resolved === 'tall') sizes[card] = resolved;
  }
  const hidden = cards(prefs?.hidden);
  for (const card of OVERVIEW_OPTIONAL_CARDS) {
    if (!order.includes(card) && !hidden.includes(card)) hidden.push(card);
  }
  return { order: [...new Set([...order, ...defaults])], hidden, columns, sizes };
}

export function overviewCards(layout: Layout, column: OverviewColumn) {
  return layout.order.filter((card) => layout.columns[card] === column && !layout.hidden.includes(card));
}

export function moveOverview(layout: Layout, card: OverviewCard, step: -1 | 1, allowed: (id: OverviewCard) => boolean = () => true): Layout {
  const column = layout.order.filter((id) => layout.columns[id] === layout.columns[card] && allowed(id));
  const index = column.indexOf(card);
  const other = column[index + step];
  if (!other) return layout;
  return { ...layout, order: layout.order.map((id) => id === card ? other : id === other ? card : id) };
}

export function dropOverview(layout: Layout, card: OverviewCard, { column, anchor, after }: OverviewDropTarget): Layout {
  if (anchor === card || (anchor && layout.columns[anchor] !== column)) return layout;
  const order = layout.order.filter((id) => id !== card);
  const targetIndex = anchor ? order.indexOf(anchor) : order.reduce((last, id, index) => layout.columns[id] === column ? index : last, -1);
  const insertAt = targetIndex < 0 ? order.length : targetIndex + (!anchor || after ? 1 : 0);
  order.splice(insertAt, 0, card);
  return { ...layout, order, columns: { ...layout.columns, [card]: column } };
}
