import { IconActionButton } from './IconActionButton';
import { useState } from 'react';
import {
  EXEMPEL_PUBLIC_CARE_LIST,
  EXEMPEL_STADSATLAS,
  buildPublicPropertyMapUrl,
  normalizePublicStreetAddress,
} from '../utils/publicPropertyVerification.ts';

export function PublicPropertyVerification({ address }: { address: string }) {
  const [confirmed, setConfirmed] = useState(false);
  const publicAddress = normalizePublicStreetAddress(address);

  const search = () => {
    const url = buildPublicPropertyMapUrl(address, confirmed);
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    setConfirmed(false);
  };

  return (
    <details className="space-y-2 border-t border-[var(--ds-border-soft)] pt-3">
      <summary className="cursor-pointer font-medium text-[var(--ds-ink)]">
        Verifiera adress och Fastighetssystem online (manuellt)
      </summary>
      <p className="text-[var(--ds-muted)]">
        Kontrollera adress och beteckning i Stadsatlas. FASTIGHETSSYSTEM-tillhörighet kräver en separat offentlig
        källa. Att en adress inte finns i en lista visar inte att den saknar FASTIGHETSSYSTEM-koppling.
        Inga uppgifter ändras här.
      </p>
      {publicAddress ? (
        <div className="space-y-2">
          <label className="flex items-start gap-2 text-[var(--ds-ink)]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.currentTarget.checked)}
            />
            <span>Jag bekräftar att <strong>{publicAddress}</strong> är offentlig och får skickas till Exempelkommunensatlas.</span>
          </label>
          <IconActionButton action="search" type="button" className="ds-btn ds-btn-secondary text-xs" disabled={!confirmed} onClick={search}>
            Sök denna adress i Stadsatlas (ny flik)
          </IconActionButton>
        </div>
      ) : (
        <p className="text-[var(--ds-muted)]">
          Ingen enskild gatuadress känns igen. Öppna kartan utan att skicka uppgifter från Fastighetssystem.
        </p>
      )}
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <a className="underline" href={EXEMPEL_STADSATLAS} target="_blank" rel="noopener noreferrer">
          Öppna kartan utan adress
        </a>
        <a className="underline" href={EXEMPEL_PUBLIC_CARE_LIST} target="_blank" rel="noopener noreferrer">
          Exempelkommunens lista över vård- och omsorgsboenden
        </a>
      </p>
    </details>
  );
}
