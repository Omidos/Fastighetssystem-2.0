/**
 * Gemensamt registerlager för kontroller/underhåll, avtal & garantier och
 * avskrivningsklasser. Samma regler används av servern och demoläget.
 */
import type {
  AppUser,
  PermissionLevel,
  PermissionModuleKey,
  RegisterCollections,
  RegisterKind,
} from '../types/index.ts';
import { canAccess } from './permissions.ts';

export const REGISTER_KINDS: RegisterKind[] = [
  'maintenances',
  'contracts',
  'depreciationClasses',
  'spareParts',
  'components',
];

export const REGISTER_LABELS: Record<RegisterKind, string> = {
  maintenances: 'Kontroller & underhåll',
  contracts: 'Avtal & garantier',
  depreciationClasses: 'Avskrivningsklasser',
  spareParts: 'Reservdelar & lager',
  components: 'Komponentregister & underhållsplan',
};

/** Behörighet: användaren behöver minst en av modulerna på given nivå. */
export const REGISTER_PERMS: Record<RegisterKind, Record<'read' | 'edit', PermissionModuleKey[]>> = {
  maintenances: { read: ['passage', 'properties', 'annual'], edit: ['passage', 'annual', 'properties'] },
  contracts: { read: ['properties', 'economy'], edit: ['properties', 'economy'] },
  depreciationClasses: { read: ['economy', 'properties'], edit: ['economy'] },
  spareParts: { read: ['properties', 'workorders', 'passage'], edit: ['properties', 'workorders', 'passage'] },
  components: { read: ['properties', 'annual', 'economy'], edit: ['properties', 'annual'] },
};

export function isRegisterKind(v: unknown): v is RegisterKind {
  return typeof v === 'string' && (REGISTER_KINDS as string[]).includes(v);
}

export function canAccessRegister(
  user: AppUser | null | undefined,
  kind: RegisterKind,
  level: Exclude<PermissionLevel, 'none'> = 'read'
): boolean {
  const mods = REGISTER_PERMS[kind][level === 'edit' ? 'edit' : 'read'];
  return mods.some((m) => canAccess(user, m, level));
}

export function emptyRegisters(): RegisterCollections {
  return { maintenances: [], contracts: [], depreciationClasses: [], spareParts: [], components: [] };
}

export function normalizeRegisters(input?: Partial<RegisterCollections> | null): RegisterCollections {
  const base = emptyRegisters();
  if (!input) return base;
  for (const k of REGISTER_KINDS) {
    const v = input[k];
    if (Array.isArray(v)) (base as unknown as Record<string, unknown[]>)[k] = v;
  }
  return base;
}

const ID_PREFIX: Record<RegisterKind, string> = {
  maintenances: 'mnt',
  contracts: 'avt',
  depreciationClasses: 'dep',
  spareParts: 'del',
  components: 'komp',
};

export function newRegisterId(kind: RegisterKind): string {
  return `${ID_PREFIX[kind]}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

type AnyRecord = { id: string } & Record<string, unknown>;

export function createInRegister<K extends RegisterKind>(
  regs: RegisterCollections,
  kind: K,
  data: Record<string, unknown>,
  actor?: string
): RegisterCollections[K][number] {
  const now = new Date().toISOString();
  const item = {
    ...data,
    id: newRegisterId(kind),
    createdAt: (data.createdAt as string) || now,
    ...(kind === 'maintenances' && actor && !data.createdBy ? { createdBy: actor } : {}),
    ...(kind === 'components' && actor && !data.updatedBy ? { updatedBy: actor } : {}),
    ...(kind === 'components' && !data.updatedAt ? { updatedAt: now } : {}),
  } as unknown as RegisterCollections[K][number];
  (regs[kind] as unknown as AnyRecord[]).unshift(item as unknown as AnyRecord);
  return item;
}

export function updateInRegister<K extends RegisterKind>(
  regs: RegisterCollections,
  kind: K,
  id: string,
  updates: Record<string, unknown>
): RegisterCollections[K][number] | undefined {
  const list = regs[kind] as unknown as AnyRecord[];
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) return undefined;
  const { id: _ignore, createdAt: _c, ...rest } = updates;
  // Monotont tidsstämpel så att expectedUpdatedAt (optimistisk samtidighet)
  // även skiljer två ändringar inom samma millisekund.
  const prevMs = Date.parse(String(list[idx].updatedAt || ''));
  const nextMs = Math.max(Date.now(), Number.isFinite(prevMs) ? prevMs + 1 : 0);
  list[idx] = { ...list[idx], ...rest, updatedAt: new Date(nextMs).toISOString() };
  return list[idx] as unknown as RegisterCollections[K][number];
}

export function deleteFromRegister(regs: RegisterCollections, kind: RegisterKind, id: string): boolean {
  const list = regs[kind] as unknown as AnyRecord[];
  const idx = list.findIndex((r) => r.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  return true;
}
