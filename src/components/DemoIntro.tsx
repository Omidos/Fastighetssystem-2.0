import React from 'react';
import { isDemoRuntime } from '../utils/standaloneMode.ts';
import { loadStoredLanguage, resolveLanguage, translate } from '../i18n/index.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

/**
 * Presentation av den publika demon. Visas endast på översiktssidan —
 * övriga sidor har bara den lilla diskreta demo-markeringen i sidhuvudet,
 * så texten inte upprepas överallt.
 */
export const DemoIntro: React.FC = () => {
  const language = resolveLanguage({ stored: loadStoredLanguage() });
  if (!isDemoRuntime()) return null;
  return (
    <section
      aria-label="Om demon"
      className="ds-card p-5 space-y-4"
      style={{ lineHeight: 1.6 }}
    >
      <div>
        <h2 className="text-lg font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
          {translate(language, 'app.name')} — demo
        </h2>
        <p className="text-sm mt-1" style={{ color: 'var(--ds-muted)' }}>
          Local-first verksamhetsstöd för fastighetsförvaltning: register,
          felanmälan med intern prioritering, komponentregister och
          underhållsplan, dokument- och mappimport samt Hustomten, en lokal
          AI-kärna som tolkar svensk text, föreslår kategori och åtgärd och
          lär sig av personalens rättelser — helt utan molntjänst. Det här är
          en demo med <strong>påhittade exempeldata</strong> som du kan testa
          direkt i webbläsaren. Källkoden finns på{' '}
          <a
            href="https://github.com/Omidos/Fastighetssystem-2.0"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-medium"
          >
            GitHub
          </a>
          .
        </p>
      </div>
      <ol className="list-none p-0 m-0 grid gap-3 sm:grid-cols-3">
        <li className="rounded-xl p-4 text-white" style={{ backgroundColor: '#0b1f3a' }}>
          <strong>{translate(language, 'demo.read')}</strong> — Läs kort om systemet och Hustomten här,
          så vet du vad du testar.
        </li>
        <li className="rounded-xl p-4 text-white" style={{ backgroundColor: '#0b1f3a' }}>
          <strong>{translate(language, 'demo.test')}</strong> — Skriv en felanmälan med egna ord,
          prioritera internt i triage-kön, granska komponenternas
          underhållsplan och sortera påhittade avtal och ritningar.
        </li>
        <li className="rounded-xl p-4 text-white" style={{ backgroundColor: '#0b1f3a' }}>
          <strong>{translate(language, 'demo.build')}</strong> — Hämta koden på GitHub, kör den
          lokalt med en startfil för Windows eller Linux och hjälp till att
          förbättra systemet.
        </li>
      </ol>
      <LanguageSwitcher />
      <details>
        <summary className="text-sm font-semibold cursor-pointer" style={{ color: 'var(--ds-ink-strong)' }}>
          Integritet i demon
        </summary>
        <p className="text-sm mt-2" style={{ color: 'var(--ds-muted)' }}>
          Demon sätter <strong>inga cookies</strong>, använder ingen spårning
          eller analys och laddar inga externa skript eller typsnitt.
          Ingenting du skriver skickas till eller sparas på någon server —
          allt lever bara i din webbläsares minne och försvinner när du
          stänger fliken. Öppnar du kartvyn hämtas kartbilder från
          OpenStreetMap/ArcGIS först då. Lägg aldrig in riktiga
          personuppgifter i demon. Läs mer i{' '}
          <a
            href="https://github.com/Omidos/Fastighetssystem-2.0/blob/main/docs/GDPR.md"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-medium"
          >
            GDPR-dokumentationen
          </a>
          .
        </p>
        <p className="text-sm mt-2" style={{ color: 'var(--ds-muted)' }}>
          Tack till Jesper för inspiration till projektkartan:{' '}
          <a
            href="https://youtu.be/jlyuf_F2pZk"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-medium"
          >
            youtu.be/jlyuf_F2pZk
          </a>
        </p>
      </details>
    </section>
  );
};
