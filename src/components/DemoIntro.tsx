import React, { useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';
import { isDemoRuntime } from '../utils/standaloneMode.ts';
import { loadStoredLanguage, resolveLanguage, translate } from '../i18n/index.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';

/**
 * Liten demo-notis längst ner på översikten. Tar aldrig över förstasidan:
 * en rad i grunden, mer info först när användaren själv fäller ut den.
 */
export const DemoIntro: React.FC = () => {
  const [open, setOpen] = useState(false);
  const language = resolveLanguage({ stored: loadStoredLanguage() });
  if (!isDemoRuntime()) return null;
  return (
    <section aria-label="Om demon" className="ds-card px-3 py-2 text-xs" style={{ color: 'var(--ds-muted)' }}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Info size={14} aria-hidden="true" />
        <span>
          <strong style={{ color: 'var(--ds-ink-strong)' }}>{translate(language, 'app.name')} — demo</strong>
          {' '}· påhittade data, sparas inte
        </span>
        <button
          type="button"
          className="ml-auto inline-flex items-center gap-1 font-semibold cursor-pointer"
          style={{ color: 'var(--ds-accent)' }}
          aria-expanded={open}
          title={open ? 'Dölj information om demon' : 'Mer information om demon'}
          onClick={() => setOpen((v) => !v)}
        >
          Mer info
          <ChevronDown size={14} aria-hidden="true" style={{ transform: open ? 'rotate(180deg)' : undefined }} />
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2" style={{ lineHeight: 1.6 }}>
          <p>
            Local-first verksamhetsstöd för fastighetsförvaltning: register,
            felanmälan med intern prioritering, komponentregister och
            underhållsplan samt Fastighetshjälpen, en lokal AI-kärna utan molntjänst.
            Testa direkt i webbläsaren — källkoden finns på{' '}
            <a href="https://github.com/Omidos/Fastighetssystem-2.0" target="_blank" rel="noopener noreferrer" className="underline font-medium">GitHub</a>.
          </p>
          <ol className="list-none p-0 m-0 flex flex-wrap gap-x-4 gap-y-1">
            <li><strong>{translate(language, 'demo.read')}</strong> — kort om systemet.</li>
            <li><strong>{translate(language, 'demo.test')}</strong> — felanmälan, triage, underhållsplan.</li>
            <li><strong>{translate(language, 'demo.build')}</strong> — hämta koden, kör lokalt.</li>
          </ol>
          <p>
            Inga cookies, ingen spårning, inga externa skript eller typsnitt.
            Ingenting skickas till eller sparas på någon server. Lägg aldrig in
            riktiga personuppgifter. Läs{' '}
            <a href="https://github.com/Omidos/Fastighetssystem-2.0/blob/main/docs/GDPR.md" target="_blank" rel="noopener noreferrer" className="underline font-medium">GDPR-dokumentationen</a>.
          </p>
          <div>
            <p><strong>Presentation</strong> — skärmbilder från demon (påhittade data):</p>
            <div className="mt-2 grid grid-cols-2 md:grid-cols-3 gap-2">
              {[
                ['overview.svg', 'Översikt med Fastighetshjälpens insikter'],
                ['property.svg', 'Fastighetssida, viktigaste först'],
                ['checklist.svg', 'Felanmälan med första-linjen-checklista'],
                ['project.svg', 'Projektchecklista med beroenden'],
                ['setup.svg', 'Första-gången-guide och moduler'],
                ['tour.svg', 'Genomgång av systemet (valfri)'],
              ].map(([file, alt]) => (
                <figure key={file} className="m-0">
                  <img src={`./screenshots/${file}`} alt={alt} loading="lazy" className="w-full rounded-lg border" />
                  <figcaption className="mt-1">{alt}</figcaption>
                </figure>
              ))}
            </div>
            <p className="mt-2">
              Vill du se systemet steg för steg? Tryck <strong>?</strong> och välj
              <strong> Genomgång av systemet</strong> — helt valfri, hoppa över
              eller avsluta när som helst och fortsätt där du slutade.
            </p>
          </div>
          <p>
            Tack till Jesper för inspiration till projektkartan:{' '}
            <a href="https://youtu.be/jlyuf_F2pZk" target="_blank" rel="noopener noreferrer" className="underline font-medium">youtu.be/jlyuf_F2pZk</a>
          </p>
          <LanguageSwitcher />
        </div>
      )}
    </section>
  );
};
