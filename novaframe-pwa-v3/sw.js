const CACHE_NAME = 'novaframe-v14';

importScripts('js/sync.js');

const ARCHIVOS_SHELL = [
    './',
    './index.html',
    './offline.html',
    './css/style.css',
    './js/app.js',
    './js/sync.js',
    './manifest.json',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './img/nosotros.png',
    './img/equipo/LuisAngel.jpg',
    './img/equipo/SimriAtlai.jpeg',
    './img/equipo/Erika.jpeg',
    './img/equipo/DanielaCamila.jpeg',
    './img/portafolio/analisis1.jpg',
    './img/portafolio/analisis1_1.jpeg',
    './img/portafolio/animacion3D_1.jpg',
    './img/portafolio/animacion3D_2.jpeg',
    './img/portafolio/experienica_inm1.jpg',
    './img/portafolio/produccion_au1.jpg'
];


/* Etapas: install */
self.addEventListener('install', function (e) {
    e.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(ARCHIVOS_SHELL);
        })
    );
    self.skipWaiting();
});


/* Etapas: activate */
self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (nombres) {
            return Promise.all(
                nombres.map(function (nombre) {
                    if (nombre !== CACHE_NAME) {
                        return caches.delete(nombre);
                    }
                })
            );
        })
    );
    self.clients.claim();
});

/* Etapas: fetch */
self.addEventListener('fetch', function (e) {
    if (e.request.method !== 'GET') return;
    if (e.request.headers.has('range')) return;
    const ruta = new URL(e.request.url).pathname;
    if (ruta.startsWith('/api/') || ruta.endsWith('.mp4')) return;

    e.respondWith(
        caches.match(e.request).then(function (respuestaCache) {
            if (respuestaCache) {
                return respuestaCache;
            }

            return fetch(e.request)
                .then(function (respuestaRed) {
                    const copia = respuestaRed.clone();
                    if (respuestaRed.status === 200 && e.request.url.startsWith(self.location.origin)) {
                        caches.open(CACHE_NAME).then(function (cache) {
                            cache.put(e.request, copia);
                        });
                    }
                    return respuestaRed;
                })
                .catch(function () {
                    if (e.request.mode === 'navigate') {
                        return caches.match('./offline.html');
                    }
                });
        })
    );
});


/* Notificaciones push */
self.addEventListener('push', function (e) {
    let datos = { titulo: 'NovaFrame', mensaje: 'Tienes una notificación nueva' };

    if (e.data) {
        try {
            datos = e.data.json();
        } catch (err) {
            datos.mensaje = e.data.text();
        }
    }

    e.waitUntil(
        self.registration.showNotification(datos.titulo, {
            body: datos.mensaje,
            icon: 'icons/icon-192.png',
            badge: 'icons/icon-192.png',
            tag: datos.tag,
            data: { url: datos.url || './index.html' }
        })
    );
});


/* Background Sync: enviar lo pendiente cuando vuelve el internet */
self.addEventListener('sync', function (e) {
    if (e.tag === SYNC_TAG) {
        e.waitUntil(sincronizarEnvios().then(avisarEnvios));
    }
});


/* Push: Al dar clic en la notificación se abre la app */
self.addEventListener('notificationclick', function (e) {
    e.notification.close();

    e.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (ventanas) {
            const destino = new URL(e.notification.data.url, self.location).href;
            if (ventanas.length > 0) {
                return ventanas[0].navigate(destino).then(function (c) { return c && c.focus(); });
            }
            return clients.openWindow(destino);
        })
    );
});