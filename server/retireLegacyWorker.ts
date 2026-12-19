/**
 * Temporary upgrade response for existing installations only. This is served by
 * the loopback server at the old generated script URL, never registered by the
 * new app and never packaged as a static service worker. It has no fetch handler.
 */
export const retireLegacyWorker = String.raw`
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
const scope = new URL(self.registration.scope);
const ourScope = loopback.has(scope.hostname) && scope.pathname === '/' && scope.origin === self.location.origin;
self.addEventListener('install', event => {
  if (ourScope) event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  if (!ourScope) return;
  event.waitUntil((async () => {
    try {
      // Replace the controller of already-open tabs before its cached shell is
      // removed. This script uses the network and never forcibly reloads tabs.
      await self.clients.claim();
      const expected = 'workbox-precache-v2-' + scope.href;
      if ((await caches.keys()).includes(expected)) {
        const cache = await caches.open(expected);
        const shell = await cache.match(new URL('index.html', scope).href, { ignoreSearch: true })
          || await cache.match(scope.href, { ignoreSearch: true });
        const icon = await cache.match(new URL('icon.svg', scope).href, { ignoreSearch: true });
        if (shell && icon && /<title>Fastighetssystem<\/title>/i.test(await shell.text())) {
          await caches.delete(expected);
        }
      }
      // Generic font caches aren't proof of Fastighetssystem ownership; leave them alone.
      // IndexedDB, localStorage and previous drafts are never touched here.
    } finally {
      await self.registration.unregister();
    }
  })());
});
`;
