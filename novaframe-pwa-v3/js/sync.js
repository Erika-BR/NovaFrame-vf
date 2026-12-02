// ====================================================
// NovaFrame PWA - sync.js
// Envío de formularios guardados en IndexedDB y notificaciones locales.
// Se carga en la página (index.html) y en el Service Worker (sw.js con importScripts),
// así el mismo código funciona con la app abierta y con la app cerrada.
// ====================================================

// Una sola URL: la PWA y el servidor viven en el mismo sitio, por eso va vacío.
const SERVER_URL = '';

// Nombre de la tarea de Background Sync (la usan app.js y sw.js)
const SYNC_TAG = 'sync-envios';

const RUTAS_ENVIO = { cotizaciones: '/api/cotizacion', mensajes: '/api/mensaje' };
const NOMBRE_ENVIO = { cotizaciones: 'cotización', mensajes: 'mensaje' };

// Abre la base SOLO para leer y escribir. Si no existe todavía, no la crea
// (la crea app.js la primera vez que se abre la aplicación).
function abrirBaseLocal() {
    return new Promise(function (resolve, reject) {
        const peticion = indexedDB.open('novaframeDB', 2);
        peticion.onupgradeneeded = function () { peticion.transaction.abort(); };
        peticion.onsuccess = function () { resolve(peticion.result); };
        peticion.onerror = function () { reject(peticion.error); };
    });
}

function leerTodos(base, almacen) {
    return new Promise(function (resolve, reject) {
        const req = base.transaction(almacen, 'readonly').objectStore(almacen).getAll();
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
    });
}

function guardarRegistro(base, almacen, registro) {
    return new Promise(function (resolve, reject) {
        const tx = base.transaction(almacen, 'readwrite');
        tx.objectStore(almacen).put(registro);
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
    });
}

// Dentro del Service Worker el registro es self.registration; en la página, el que da "ready"
function obtenerRegistro() {
    if (self.registration) return Promise.resolve(self.registration);
    return navigator.serviceWorker.ready;
}

// Muestra una notificación local (sin servidor). Solo si el usuario dio permiso.
async function notificar(titulo, mensaje, etiqueta) {
    if (!('Notification' in self) || Notification.permission !== 'granted') return false;
    const registro = await obtenerRegistro();
    await registro.showNotification(titulo, {
        body: mensaje,
        icon: 'icons/icon-192.png',
        badge: 'icons/icon-192.png',
        tag: etiqueta,
        data: { url: './index.html#contacto' }
    });
    return true;
}

// Envía al servidor todo lo que quedó pendiente (cotizaciones y mensajes).
// Devuelve la lista de lo enviado. Si no hay internet o el servidor falla, lanza un error
// y lo pendiente se vuelve a intentar después.
async function sincronizarEnvios() {
    const base = await abrirBaseLocal();
    const enviados = [];
    try {
        const registro = await obtenerRegistro();
        const suscripcion = await registro.pushManager.getSubscription();
        const endpoint = suscripcion ? suscripcion.endpoint : null;

        for (const almacen of ['cotizaciones', 'mensajes']) {
            const pendientes = (await leerTodos(base, almacen)).filter(function (r) { return !r.enviado; });
            for (const reg of pendientes) {
                const respuesta = await fetch(SERVER_URL + RUTAS_ENVIO[almacen], {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Object.assign({}, reg, { endpoint: endpoint }))
                });
                if (!respuesta.ok) throw new Error('El servidor respondió ' + respuesta.status);
                const datos = await respuesta.json();
                reg.enviado = true;
                reg.folio = datos.folio;
                await guardarRegistro(base, almacen, reg);
                enviados.push({ tipo: almacen, folio: datos.folio, push: !!datos.push });
            }
        }
    } finally {
        base.close();
    }
    return enviados;
}

// Si el servidor no pudo mandar el push (el cliente no activó los avisos del servidor),
// se muestra la confirmación como notificación local para que el cliente siempre la vea.
async function avisarEnvios(enviados) {
    for (const e of enviados) {
        if (!e.push) {
            await notificar('NovaFrame · Enviado',
                'Tu ' + NOMBRE_ENVIO[e.tipo] + ' se ha enviado correctamente. Folio ' + e.folio + '.',
                'envio-' + e.folio);
        }
    }
}
