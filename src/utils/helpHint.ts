/** Första-besök-tips: en liten, avfärdbar notis — aldrig en tvingande rundtur. */
export const HELP_HINT_STORAGE_KEY = 'fastighetssystem-help-hint-dismissed';

export function shouldShowHelpHint(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(HELP_HINT_STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

export function dismissHelpHint(storage: Pick<Storage, 'setItem'> | null | undefined): void {
  try {
    storage?.setItem(HELP_HINT_STORAGE_KEY, '1');
  } catch {
    // Privat läge/blockerad lagring: tipset visas bara den här sessionen.
  }
}
