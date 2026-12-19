import { createContext, useContext, type ReactNode } from 'react';

export const PurgeAccess = createContext(false);
export const useCanPurge = () => useContext(PurgeAccess);

export function PurgeOnly({ children }: { children: ReactNode }) {
  return useCanPurge() ? <>{children}</> : null;
}
