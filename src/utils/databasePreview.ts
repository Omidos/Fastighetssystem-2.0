type PreviewRow = { name: string; objectNo: string; address: string };
export type DatabasePreview = { count: number; rows: PreviewRow[] };

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, 250) : '';
}

/** Decode the limited, read-only demonstration view without importing sensitive fields. */
export function readDatabasePreview(raw: string): DatabasePreview {
  const bundle = object(JSON.parse(raw.replace(/^\uFEFF/, '')));
  const properties = object(bundle?.data)?.properties;
  if (!Array.isArray(properties)) throw new Error('Välj en FASTIGHETSSYSTEM-JSON med lokaler.');
  const rows = properties.flatMap(value => {
    const row = object(value);
    if (!row || row.archived === true) return [];
    return [{ name: text(row.name), objectNo: text(row.objectNo), address: text(row.address) }];
  });
  return { count: rows.length, rows: rows.slice(0, 30) };
}
