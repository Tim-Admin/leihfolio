// Hält die App für unterwegs ohne Internet bereit.
// Erst das Netz fragen (dann kommen neue Versionen sofort an), nach 4 Sekunden oder offline die gespeicherte Kopie nehmen.
const SPEICHER = 'leihfolio-app';
const DATEIEN = ['./', 'app.js', 'logik.js', 'speicher.js', 'krypto.js', 'abgleich.js', 'qrcode.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

addEventListener('install', e => e.waitUntil(caches.open(SPEICHER)
  .then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: 'reload' })))).then(() => skipWaiting())));

addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(alle => Promise.all(alle.filter(n => n !== SPEICHER).map(n => caches.delete(n)))).then(() => clients.claim())));

addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith('/app/')) return;
  const netz = fetch(e.request);
  e.waitUntil(netz.then(async r => {
    if (r.ok) await (await caches.open(SPEICHER)).put(e.request, r.clone());
  }).catch(() => {}));
  e.respondWith((async () => {
    try {
      return await Promise.race([netz.then(r => r.clone()), new Promise((_, nein) => setTimeout(nein, 4000))]);
    } catch {
      return (await caches.match(e.request, { ignoreSearch: true })) ?? netz.then(r => r.clone());
    }
  })());
});
