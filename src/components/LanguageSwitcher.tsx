import React, { useState } from 'react';
import { LANGUAGES, loadStoredLanguage, resolveLanguage, storeLanguage, translate } from '../i18n/index.ts';

/**
 * Språkväljare: manuellt val sparas i webbläsaren och vinner över
 * autodetektering (sv* → svenska, övriga → engelska tillsvidare).
 */
export const LanguageSwitcher: React.FC<{ orgDefault?: string; className?: string }> = ({
  orgDefault,
  className,
}) => {
  const [language, setLanguage] = useState<string>(() =>
    resolveLanguage({ stored: loadStoredLanguage(), orgDefault })
  );
  return (
    <label className={className || 'flex items-center gap-2 text-xs'}>
      <span>{translate(language, 'common.language')}</span>
      <select
        aria-label={translate(language, 'common.language')}
        value={language}
        onChange={(e) => {
          setLanguage(e.target.value);
          storeLanguage(e.target.value);
          document.documentElement.lang = e.target.value;
        }}
        className="ds-input"
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
};
