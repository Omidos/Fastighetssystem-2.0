import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, setApiSessionMode } from '../src/services/api.ts';

afterEach(() => vi.unstubAllGlobals());

describe('serverbekräftade sparningar', () => {
  it('kastar vid frånkoppling i stället för att rapportera en osparad ändring som sparad', async () => {
    setApiSessionMode('express');
    const fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    vi.stubGlobal('fetch', fetch);
    await expect(api.updateWorkOrder('synthetic', { title: 'Prova' })).rejects.toThrow('Ingen sparning bekräftades');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('behandlar inte ett svar om framtida bearbetning som bekräftad sparning', async () => {
    setApiSessionMode('express');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 202 })));
    await expect(api.updateWorkOrder('synthetic', { title: 'Prova' })).rejects.toThrow('inte bekräftat sparningen');
  });
});

describe('uppdateringsstart', () => {
  it('accepterar HTTP 202 enbart när uppdateringsstarten bekräftats', async () => {
    setApiSessionMode('express');
    const started = { ok: true, started: true, status: { state: 'checking' } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(started), { status: 202 })));
    await expect(api.applySelfUpdate('v2099.12.29-2359')).resolves.toEqual(started);
    await expect(api.updateWorkOrder('synthetic', { title: 'Prova' })).rejects.toThrow('inte bekräftat sparningen');
  });
  it('godkänner inte ett tomt 202-svar som bekräftad uppdatering', async () => {
    setApiSessionMode('express');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 202 })));
    await expect(api.applySelfUpdate('v2099.12.29-2359')).rejects.toThrow('bekräfta att uppdateringen startade');
  });
});
