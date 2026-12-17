// Service worker de PostCredits: lo mínimo para que la app se pueda instalar (PWA) y abra
// aunque falle la conexión. No cachea datos de TMDB ni los archivos de la app (llevan ?v=…):
// solo guarda la última página principal para mostrarla sin conexión.
const CACHE = 'pc-shell-v1';

self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(CACHE).then(c => c.add('/')).catch(() => {}));
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.mode !== 'navigate' || new URL(req.url).origin !== self.location.origin) return;
    event.respondWith(
        fetch(req)
            .then(res => {
                if (res.ok && new URL(req.url).pathname === '/') {
                    const copy = res.clone();
                    caches.open(CACHE).then(c => c.put('/', copy));
                }
                return res;
            })
            .catch(() => caches.match('/').then(r => r || Response.error()))
    );
});
