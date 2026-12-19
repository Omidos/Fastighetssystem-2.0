import type { ModuleConfig, OptionalModuleKey, RoleKey } from '../types/index.ts';

/** Explicit choices win; missing flags are enabled for administrators. */
const LEGACY_OPT_IN_MODULES = new Set<OptionalModuleKey>(['passage', 'fireSafety', 'inspection']);

export function isOptionalModuleEnabled(
  key: OptionalModuleKey,
  config: ModuleConfig | undefined,
  role?: RoleKey,
): boolean {
  const saved = config?.modules?.[key];
  if (typeof saved === 'boolean') return saved;
  return role === 'admin' || !LEGACY_OPT_IN_MODULES.has(key);
}
