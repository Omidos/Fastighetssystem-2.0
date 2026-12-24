import { IconActionButton } from './IconActionButton';
import React, { useState } from 'react';
import type { PropertyOwner, PublicRoleContact } from '../types/index.ts';
import { prepareRoleContactImport, uniqueRoleContacts } from '../utils/publicRoleContacts.ts';

export function PublicRoleContactsPanel({ owners, saved, onSave }: {
  owners: PropertyOwner[];
  saved: PublicRoleContact[];
  onSave: (contacts: PublicRoleContact[]) => Promise<void>;
}) {
  const [preview, setPreview] = useState<PublicRoleContact[]>([]);
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load(file?: File) {
    if (!file) return;
    setPreview([]);
    setChecked(new Set());
    setMessage('');
    try {
      if (file.size > 200_000) throw new Error('Kontaktlistan är för stor.');
      const parsed = prepareRoleContactImport(JSON.parse(await file.text()), owners);
      setPreview(parsed.contacts);
      setMessage(`${parsed.contacts.length} förslag. ${parsed.rejected} rad(er) saknar säker matchning och lästes inte in.`);
    } catch {
      setMessage('Kunde inte läsa kontaktlistan. Välj en giltig JSON-fil med funktionsadresser.');
    }
  }
  async function save(next: PublicRoleContact[], messageAfter: string) {
    setBusy(true);
    try {
      await onSave(uniqueRoleContacts(next));
      setMessage(messageAfter);
    } catch {
      setMessage('Kunde inte spara kontaktlistan i profilen.');
    } finally { setBusy(false); }
  }
  return <details className="space-y-2 border-t pt-2.5" style={{ borderColor: 'var(--ds-border)' }}>
    <summary className="cursor-pointer font-medium">Godkända funktionsadresser</summary>
    <p>Kontrollera kontaktsidan och godkänn adresserna du vill behålla. De sparas i din profil och gäller endast den valda fastighetens ägare.</p>
    <label className="block">Läs in kontaktlista
      <input type="file" accept=".json,application/json" disabled={busy} className="ml-2"
        onChange={(event) => {
          void load(event.currentTarget.files?.[0]);
          event.currentTarget.value = '';
        }} />
    </label>
    {preview.length > 0 && <div className="space-y-2">
      <button type="button" className="ds-btn-secondary px-2 py-1" disabled={busy}
        onClick={() => setChecked(new Set(preview.map((_, i) => i)))}>Markera alla förslag</button>
      {preview.map((entry, i) => <div key={entry.ownerId + entry.email} className="flex items-center flex-wrap gap-2">
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={checked.has(i)} disabled={busy} onChange={(event) => {
            const on = event.currentTarget.checked;
            setChecked((old) => { const next = new Set(old); if (on) next.add(i); else next.delete(i); return next; });
          }} />
          {owners.find((o) => o.id === entry.ownerId)?.name}: {entry.email}
        </label>
        <a className="underline" href={entry.source} target="_blank" rel="noopener noreferrer">Källa</a>
      </div>)}
      <button type="button" className="ds-btn-primary px-2 py-1" disabled={busy || !checked.size} onClick={() => {
        void save([...saved, ...preview.filter((_, i) => checked.has(i))], 'Godkända funktionsadresser sparade.');
      }}>Spara markerade</button>
    </div>}
    {saved.length > 0 && <ul aria-label="Sparade adresser" className="space-y-1">
      {saved.map((entry) => <li key={entry.ownerId + entry.email} className="flex flex-wrap items-center gap-2">
        <span>{owners.find((o) => o.id === entry.ownerId)?.name || 'Ej tillgänglig fastighetsägare'}: {entry.email}</span>
        <IconActionButton action="delete" type="button" className="ds-btn-secondary px-2 py-1" disabled={busy}
          title={`Ta bort ${entry.email} från undantagen`} aria-label={`Ta bort ${entry.email} från undantagen`}
          onClick={() => void save(saved.filter((item) => item.ownerId !== entry.ownerId || item.email !== entry.email), 'Undantag borttaget.')}>Ta bort undantag</IconActionButton>
      </li>)}
    </ul>}
    {message && <p role="status">{message}</p>}
  </details>;
}
