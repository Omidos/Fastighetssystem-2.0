import { createContext, useContext, type ReactNode } from 'react';

export const PurgeAccess = createContext(false);
export const useCanPurge = () => useContext(PurgeAccess);

/**
 * Inget får raderas direkt på vanliga sidor — poster arkiveras där,
 * och permanent borttagning (Purge) sker endast av admin under
 * Inställningar → Tabeller & Arkiv → Arkiv.
 */
export function PurgeOnly({ children: _children }: { children: ReactNode }) {
  return null;
}
