import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { Archive, Check, Copy, Loader2 } from 'lucide-react';
import { IconActionButton } from './IconActionButton';
import { LinkedReminderButton } from './LinkedReminderButton';

describe('gemensamma ikonåtgärder', () => {
  it('ersätter synlig text men bevarar namn, tooltip, typ och destruktiv färgklass', () => {
    const html = renderToStaticMarkup(<IconActionButton action="archive" type="button" className="ds-btn-secondary text-rose-600" disabled><Archive style={{ color: 'var(--ds-warn)' }}/><span>Arkivera fastighet</span></IconActionButton>);
    expect(html).toContain('aria-label="Arkivera fastighet"');
    expect(html).toContain('title="Arkivera fastighet"');
    expect(html).toContain('data-tooltip="Arkivera fastighet"');
    expect(html).toContain('data-action="archive"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('var(--ds-warn)');
    expect(html).not.toContain('>Arkivera fastighet<');
  });
  it('återställ använder egen ikon, explicit namn prioriteras och laddningsstatus bevaras', () => {
    const restore = renderToStaticMarkup(<IconActionButton action="archive"><Archive/><span>Återställ fastighet</span></IconActionButton>);
    expect(restore).toContain('data-action="restore"');
    expect(restore).toContain('aria-label="Återställ fastighet"');
    const busy = renderToStaticMarkup(<IconActionButton action="export" disabled aria-label="Exportera rapport"><Loader2 className="animate-spin"/><span>Exporterar…</span></IconActionButton>);
    expect(busy).toContain('aria-label="Exportera rapport"'); expect(busy).toContain('animate-spin'); expect(busy).not.toContain('>Exporterar…<');
  });
  it('behåller kopieringsfeedback och ikontext i påminnelsen', () => {
    const copied = renderToStaticMarkup(<IconActionButton action="copy"><Check/><span>Kopierad</span></IconActionButton>);
    expect(copied).toContain('lucide-check'); expect(copied).toContain('aria-label="Kopierad"');
    const reminder = renderToStaticMarkup(<LinkedReminderButton onClick={()=>{}}/>);
    expect(reminder).toContain('aria-label="Påminn mig"'); expect(reminder).toContain('lucide-bell'); expect(reminder).not.toContain('>Påminn mig<');
  });
  it('ger en textbaserad åtgärd ikon utan att ändra native button-props', () => {
    const html = renderToStaticMarkup(<IconActionButton action="copy" type="button" aria-pressed={false}>Kopiera</IconActionButton>);
    expect(html).toContain('lucide-copy'); expect(html).toContain('aria-pressed="false"'); expect(html).toContain('aria-label="Kopiera"');
  });
});
