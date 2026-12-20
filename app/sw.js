/* Hexa Sport - Service Worker
   Permette all'app di aprirsi anche senza connessione.
   Strategia:
   - all'installazione mette in cache il "guscio" dell'app (index.html, manifest, icone)
   - le richieste di navigazione: prima la rete (max 4 secondi), se manca o è lenta usa la copia in cache
   - gli altri file (script CDN, font): prima la cache, poi la rete (e li memorizza)
   - le chiamate a Firebase/Firestore NON vengono intercettate (servono in tempo reale)
*/
var CACHE = 'hexa-sport-v4';
// Se la rete non risponde entro questo tempo (palazzetto con poco segnale), si apre la copia salvata
var NAV_TIMEOUT = 4000;
var CORE = [
  './',
  './index.html',
  './manifest.json',
  './favicon.ico',
  './pwa_icons/favicon-hexa.png',
  './pwa_icons/icon-32.png',
  './pwa_icons/icon-152.png',
  './pwa_icons/icon-167.png',
  './pwa_icons/icon-180.png',
  './pwa_icons/icon-192.png',
  './pwa_icons/icon-512.png',
  './pwa_icons/icon-1024.png'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // .add per ogni file singolarmente: se uno manca, non blocca gli altri
      return Promise.all(CORE.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var href = req.url;
  // Non intercettare le chiamate ai servizi Firebase/Google (servono la rete viva)
  if (/firestore\.googleapis|firebaseio|firebaseinstallations|identitytoolkit|securetoken|google-analytics|googletagmanager/.test(href)) {
    return;
  }

  // Navigazione (apertura pagina): prima la rete, ma senza aspettare all'infinito.
  // - rete veloce: versione nuova dal sito (e la salva per la prossima volta)
  // - rete lenta (oltre 4 secondi) o assente: si apre subito la copia salvata
  // - il sito risponde con un errore (es. 404 durante un caricamento): si usa la copia salvata
  //   e l'errore NON viene salvato al posto dell'app
  if (req.mode === 'navigate') {
    e.respondWith(new Promise(function (resolve) {
      var done = false;
      function finish(res) { if (!done && res) { done = true; clearTimeout(timer); resolve(res); } }
      function fromCache() {
        return caches.match('./index.html').then(function (hit) { return hit || caches.match('./'); });
      }
      var timer = setTimeout(function () { fromCache().then(function (hit) { if (hit) finish(hit); }); }, NAV_TIMEOUT);
      fetch(req).then(function (res) {
        if (res && res.type === 'opaqueredirect') { finish(res); return; }   // indirizzo che rimanda altrove: lo segue il browser
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
          finish(res);
        } else {
          fromCache().then(function (hit) { finish(hit || res); });
        }
      }).catch(function () {
        fromCache().then(function (hit) { finish(hit || Response.error()); });
      });
    }));
    return;
  }

  // Altri file: prima la cache, poi la rete (e memorizza per la prossima volta)
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
    })
  );
});
