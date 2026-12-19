// Trevägssammanslagning av databasen när flera sparar mot samma fil (delad mapp).
// base   = versionen som senast lästes in eller sparades av den här webbläsaren
// mine   = den här webbläsarens nuvarande data
// theirs = det som just nu ligger i filen (sparat av någon annan)
// Poster med id slås ihop var för sig: den egna versionen vinner bara för poster
// som den här webbläsaren faktiskt har ändrat, lagt till eller tagit bort.
import type { BackupBundle, VaultSnapshotEntry } from '../types/index.ts';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

type WithId = { id: string };

function isIdArray(v: unknown): v is WithId[] {
  return (
    Array.isArray(v) &&
    v.every((x) => x !== null && typeof x === 'object' && typeof (x as WithId).id === 'string')
  );
}

/** Väljer egna värdet om det är ändrat sedan base, annars det andras. */
function mergeValue<T>(base: T | undefined, mine: T | undefined, theirs: T | undefined): T | undefined {
  return same(mine, base) ? theirs : mine;
}

/** Slår ihop listor med poster som har id, post för post. */
export function mergeById<T extends WithId>(
  base: T[] | undefined,
  mine: T[] | undefined,
  theirs: T[] | undefined
): T[] {
  const b = new Map((base || []).map((x) => [x.id, x]));
  const m = new Map((mine || []).map((x) => [x.id, x]));
  const t = new Map((theirs || []).map((x) => [x.id, x]));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const x of [...(theirs || []), ...(mine || [])]) {
    if (!seen.has(x.id)) {
      seen.add(x.id);
      order.push(x.id);
    }
  }
  const out: T[] = [];
  for (const id of order) {
    const pick = same(m.get(id), b.get(id)) ? t.get(id) : m.get(id);
    if (pick !== undefined) out.push(pick);
  }
  return out;
}

function mergeField(base: unknown, mine: unknown, theirs: unknown): unknown {
  const lists = [base, mine, theirs].filter((v) => v !== undefined);
  if (lists.length > 0 && lists.every(isIdArray)) {
    return mergeById(base as WithId[], mine as WithId[], theirs as WithId[]);
  }
  return mergeValue(base, mine, theirs);
}

export function mergeBundles(base: BackupBundle, mine: BackupBundle, theirs: BackupBundle): BackupBundle {
  const bd = (base.data || {}) as Record<string, unknown>;
  const md = (mine.data || {}) as Record<string, unknown>;
  const td = (theirs.data || {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(td), ...Object.keys(md)])) {
    const v = mergeField(bd[key], md[key], td[key]);
    if (v !== undefined) data[key] = v;
  }
  const counts: Record<string, number> = { ...(mine.counts || {}) };
  for (const key of Object.keys(counts)) {
    const v = data[key];
    if (Array.isArray(v)) counts[key] = v.length;
  }
  return { ...mine, counts, data: data as BackupBundle['data'] };
}

/** Versionshistoriken i filen: union av båda, nyast först. */
export function mergeBackups(
  mine: VaultSnapshotEntry[],
  theirs: VaultSnapshotEntry[],
  max: number
): VaultSnapshotEntry[] {
  const byId = new Map<string, VaultSnapshotEntry>();
  for (const e of [...(theirs || []), ...(mine || [])]) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, max);
}
