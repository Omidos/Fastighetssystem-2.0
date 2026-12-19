import React, { createContext, useContext, useMemo } from 'react';
import { UserProfile, UserProfileUpdate } from '../types/index.ts';

interface UserPrefsContextValue {
  userId: string;
  profile: UserProfile | undefined;
  updateProfilePrefs: (updates: UserProfileUpdate) => void;
}

const UserPrefsContext = createContext<UserPrefsContextValue>({
  userId: '',
  profile: undefined,
  updateProfilePrefs: () => {
    // no-op outside provider
  },
});

export const UserPrefsProvider: React.FC<{
  userId: string;
  profile: UserProfile | undefined;
  onSaveProfile: (updates: UserProfileUpdate) => Promise<void> | void;
  children: React.ReactNode;
}> = ({ userId, profile, onSaveProfile, children }) => {
  const value = useMemo<UserPrefsContextValue>(
    () => ({
      userId,
      profile,
      updateProfilePrefs: (updates: UserProfileUpdate) => {
        if (!userId) return;
        void onSaveProfile(updates);
      },
    }),
    [userId, profile, onSaveProfile]
  );

  return <UserPrefsContext.Provider value={value}>{children}</UserPrefsContext.Provider>;
};

export function useUserPrefs(): UserPrefsContextValue {
  return useContext(UserPrefsContext);
}
