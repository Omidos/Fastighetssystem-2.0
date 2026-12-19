import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { retireLegacyWorker } from '../server/retireLegacyWorker.ts';

async function activate({ origin = 'http://127.0.0.1:3086', scopePath = '/', title = 'Fastighetssystem', icon = true } = {}) {
  const handlers = new Map<string, (event: { waitUntil: (p: Promise<unknown>) => void }) => void>();
  const cacheName = `workbox-precache-v2-${origin}${scopePath}`;
  const deleteCache = vi.fn();
  const unregister = vi.fn(async () => true);
  const skipWaiting = vi.fn(async () => {});
  const cache = { match: vi.fn(async (key: string) => {
    if (key.endsWith('/index.html')) return { text: async () => `<head><title>${title}</title></head>` };
    return icon && key.endsWith('/icon.svg') ? {} : undefined;
  }) };
  const names = [cacheName, 'google-fonts-cache', 'different-app', 'workbox-precache-v2-another-scope'];
  runInNewContext(retireLegacyWorker, {
    URL,
    caches: { keys: async () => names, open: async () => cache, delete: deleteCache },
    self: {
      location: new URL('/sw.js', origin),
      registration: { scope: origin + scopePath, unregister },
      addEventListener: (type: string, handler: never) => handlers.set(type, handler),
      clients: { claim: async () => {} },
      skipWaiting,
    },
  });
  const pending: Promise<unknown>[] = [];
  handlers.get('install')?.({ waitUntil: (p) => pending.push(p) });
  handlers.get('activate')?.({ waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return { deleteCache, unregister, skipWaiting, handlers, cacheName };
}

describe('avveckling av tidigare FASTIGHETSSYSTEM-serviceworker', () => {
  it('rensar enbart identifierad FASTIGHETSSYSTEM-precache, avregistrerar och fångar inte trafik', async () => {
    const { deleteCache, unregister, skipWaiting, handlers, cacheName } = await activate();
    expect(deleteCache.mock.calls).toEqual([[cacheName]]);
    expect(unregister).toHaveBeenCalledOnce();
    expect(skipWaiting).toHaveBeenCalledOnce();
    expect(handlers.has('fetch')).toBe(false);
  });

  it.each([{ title: 'Annat system' }, { icon: false }])('raderar inte oidentifierat cacheinnehåll %j', async (context) => {
    const { deleteCache } = await activate(context);
    expect(deleteCache).not.toHaveBeenCalled();
  });

  it.each([{ origin: 'https://example.test' }, { scopePath: '/annat/' }])('rör inte andra domäner eller omfång %j', async (context) => {
    const { unregister, skipWaiting, deleteCache } = await activate(context);
    expect(unregister).not.toHaveBeenCalled();
    expect(skipWaiting).not.toHaveBeenCalled();
    expect(deleteCache).not.toHaveBeenCalled();
  });
});
