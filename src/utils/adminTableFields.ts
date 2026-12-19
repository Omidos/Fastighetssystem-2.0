const FIELDS = {
  users: { name: 140, title: 120, email: 254, phone: 40 },
  properties: { name: 200, address: 240, municipality: 100, note: 4000 },
  occupancies: { name: 200, contactName: 140, contactEmail: 254, contactPhone: 40, note: 4000 },
  projects: { name: 200, description: 4000 },
} as const;

export type AdminTable = keyof typeof FIELDS;
export const adminFieldLimit = (table: string, field: string): number | undefined => {
  if (!Object.hasOwn(FIELDS, table)) return undefined;
  const fields: Readonly<Record<string, number>> = FIELDS[table as AdminTable];
  return Object.hasOwn(fields, field) ? fields[field] : undefined;
};

export const adminEditableFields = (table: string): string[] =>
  Object.hasOwn(FIELDS, table) ? Object.keys(FIELDS[table as AdminTable]) : [];

export function validateAdminCell(table: string, field: string, value: unknown): string {
  const max = adminFieldLimit(table, field);
  if (!max || typeof value !== 'string') throw new Error('Det här fältet kan inte ändras i tabellvyn.');
  const text = value.trim();
  if (text.length > max) throw new Error(`Max ${max} tecken i det här fältet.`);
  if (field === 'name' && !text) throw new Error('Ett namn måste anges.');
  if (text && /email/i.test(field) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) throw new Error('Ange en giltig e-postadress.');
  return text;
}
