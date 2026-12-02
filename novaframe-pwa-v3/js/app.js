// ====================================================
// NovaFrame PWA - app.js
// Agencia de producción audiovisual, VFX y experiencias inmersivas
// ====================================================

// La dirección del servidor (SERVER_URL) está en js/sync.js.

// Clave pública VAPID (la privada solo está en el servidor)
const VAPID_PUBLIC_KEY = 'BB5YeRiFW1ucraHZyr74SzagjE-MkmG0uA5YDBjTuuQVIVtoEnKsGipX7ytew5_zHo5fJupKkF6gRWqTldCOOR0';


/* INICIO: 1. Registro del Service Worker */
if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js')
            .then(function (reg) {
                console.log('Service Worker registrado. Scope:', reg.scope);
            })
            .catch(function (err) {
                console.log('Error al registrar el Service Worker:', err);
            });
    });
}


/* FIN: 1. Registro del Service Worker */


/* INICIO: 2. Splash y navegación entre secciones */
const splash = document.getElementById('splash');
const secciones = document.querySelectorAll('.seccion');
const botonesMenu = document.querySelectorAll('#shell-nav button');

// El splash se oculta a los 2 segundos
setTimeout(function () {
    splash.classList.add('oculto');
}, 2000);

function mostrarSeccion(id) {
    if (!document.getElementById(id)) id = 'inicio';
    secciones.forEach(function (s) { s.hidden = (s.id !== id); });
    botonesMenu.forEach(function (b) { b.classList.toggle('activo', b.dataset.ir === id); });
    window.scrollTo(0, 0);
    history.replaceState(null, '', '#' + id);
    activarAnimaciones();
    document.body.classList.toggle('modo-admin', id === 'admin');
    if (id === 'admin') abrirAdmin();
}

// Cualquier botón o enlace con data-ir lleva a esa sección
document.addEventListener('click', function (e) {
    const destino = e.target.closest('[data-ir]');
    if (destino) {
        e.preventDefault();
        mostrarSeccion(destino.dataset.ir);
    }
});

// Animación de aparición al hacer scroll
function activarAnimaciones() {
    const elementos = document.querySelectorAll('.seccion:not([hidden]) .reveal:not(.visible)');
    if (!('IntersectionObserver' in window)) {
        elementos.forEach(function (el) { el.classList.add('visible'); });
        return;
    }
    const observador = new IntersectionObserver(function (entradas) {
        entradas.forEach(function (entrada) {
            if (entrada.isIntersecting) {
                entrada.target.classList.add('visible');
                observador.unobserve(entrada.target);
            }
        });
    }, { threshold: 0.15 });
    elementos.forEach(function (el) { observador.observe(el); });
}


/* FIN: 2. Splash y navegación entre secciones */


/* INICIO: 3. Estado de la red */
const estadoRed = document.getElementById('estado-red');

function actualizarEstadoRed() {
    if (navigator.onLine) {
        estadoRed.textContent = 'En línea';
        estadoRed.classList.remove('offline');
    } else {
        estadoRed.textContent = 'Sin conexión';
        estadoRed.classList.add('offline');
    }
}

window.addEventListener('online', actualizarEstadoRed);
window.addEventListener('offline', actualizarEstadoRed);
actualizarEstadoRed();


/* FIN: 3. Estado de la red */


/* INICIO: 4. IndexedDB */
// Almacén "cotizaciones" y almacén "mensajes": todo lo que el cliente envía se guarda aquí
// primero, así no se pierde aunque no haya internet.
let db;

const peticion = indexedDB.open('novaframeDB', 2);

peticion.onupgradeneeded = function (e) {
    const base = e.target.result;
    if (!base.objectStoreNames.contains('cotizaciones')) base.createObjectStore('cotizaciones', { keyPath: 'uid' });
    if (!base.objectStoreNames.contains('mensajes')) base.createObjectStore('mensajes', { keyPath: 'uid' });
    console.log('Base de datos creada');
};

peticion.onsuccess = function (e) {
    db = e.target.result;
    console.log('Base de datos abierta');
    mostrarPendientes();
    sincronizar();
};

peticion.onerror = function () {
    console.log('Error al abrir IndexedDB');
};

function guardarLocal(almacen, registro) {
    return new Promise(function (resolve, reject) {
        const tx = db.transaction(almacen, 'readwrite');
        tx.objectStore(almacen).add(registro);
        tx.oncomplete = resolve;
        tx.onerror = function () { reject(tx.error); };
    });
}

function contarPendientes(almacen) {
    return new Promise(function (resolve) {
        const req = db.transaction(almacen, 'readonly').objectStore(almacen).getAll();
        req.onsuccess = function () {
            resolve(req.result.filter(function (r) { return !r.enviado; }).length);
        };
        req.onerror = function () { resolve(0); };
    });
}

async function mostrarPendientes() {
    if (!db) return;
    const total = (await contarPendientes('cotizaciones')) + (await contarPendientes('mensajes'));
    document.getElementById('pendientes').textContent = total === 0 ? ''
        : 'Tienes ' + total + ' envío(s) guardado(s) en este dispositivo que se enviarán al volver el internet.';
}


/* FIN: 4. IndexedDB */


/* INICIO: 4b. Cómo trabajamos: pasos que avanzan solos y se pueden tocar */
const PASOS = [
    { titulo: 'Brief', texto: 'Nos cuentas qué necesitas, para quién y para cuándo. Escuchamos tus objetivos y revisamos qué material ya tienes.', entrega: 'Resultado: un resumen claro del proyecto.' },
    { titulo: 'Preproducción', texto: 'Definimos guion, estilo visual, fechas y presupuesto. Planeamos cada etapa antes de grabar, animar o analizar.', entrega: 'Resultado: propuesta, calendario y cotización.' },
    { titulo: 'Producción', texto: 'Grabamos, modelamos o diseñamos lo que el proyecto necesita. Si es análisis de datos, limpiamos y modelamos tu información.', entrega: 'Resultado: el material base del proyecto.' },
    { titulo: 'Postproducción', texto: 'Editamos, animamos, damos color y mezclamos el sonido. En datos, armamos el dashboard y sus indicadores.', entrega: 'Resultado: una primera versión para tu revisión.' },
    { titulo: 'Entrega', texto: 'Recibes los archivos finales en los formatos que vas a usar, con los ajustes que pediste en la revisión.', entrega: 'Resultado: tu proyecto terminado y listo para usarse.' }
];
let pasoActual = 0;
let temporizadorPasos = null;

function mostrarPaso(i) {
    pasoActual = i;
    document.querySelectorAll('#proceso .paso').forEach(function (b, n) {
        b.classList.toggle('activo', n === i);
        b.classList.toggle('hecho', n < i);
    });
    document.getElementById('linea-progreso').style.width = (i / (PASOS.length - 1) * 100) + '%';
    const detalle = document.getElementById('detalle-paso');
    document.getElementById('paso-titulo').textContent = (i + 1) + '. ' + PASOS[i].titulo;
    document.getElementById('paso-texto').textContent = PASOS[i].texto;
    document.getElementById('paso-entrega').textContent = PASOS[i].entrega;
    // reinicia la animación de aparición
    detalle.style.animation = 'none';
    void detalle.offsetWidth;
    detalle.style.animation = '';
}

document.getElementById('proceso').addEventListener('click', function (e) {
    const boton = e.target.closest('.paso');
    if (!boton) return;
    clearInterval(temporizadorPasos); // si el cliente toca un paso, dejan de avanzar solos
    mostrarPaso(Number(boton.dataset.paso));
});

mostrarPaso(0);
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    temporizadorPasos = setInterval(function () { mostrarPaso((pasoActual + 1) % PASOS.length); }, 4500);
}


/* FIN: 4b. Cómo trabajamos: pasos que avanzan solos y se pueden tocar */


/* INICIO: 5. Portafolio: filtro por servicio y ventana del proyecto */
// El botón "Ver trabajos" de Servicios lleva al portafolio ya filtrado por ese servicio
document.addEventListener('click', function (e) {
    const boton = e.target.closest('[data-trabajos]');
    if (!boton) return;
    mostrarSeccion('portafolio');
    const filtro = document.querySelector('#filtros [data-filtro="' + boton.dataset.trabajos + '"]');
    if (filtro) filtro.click();
});

document.getElementById('filtros').addEventListener('click', function (e) {
    const boton = e.target.closest('button');
    if (!boton) return;
    document.querySelectorAll('#filtros button').forEach(function (b) {
        b.classList.toggle('activo', b === boton);
        b.classList.toggle('secundario', b !== boton);
    });
    document.querySelectorAll('#galeria .proyecto').forEach(function (p) {
        p.hidden = boton.dataset.filtro !== 'todos' && p.dataset.servicio !== boton.dataset.filtro;
        if (!p.hidden) p.classList.add('visible');
    });
});


// Al tocar un proyecto se abre una ventana con más detalle (y el dashboard, si es de datos)
const modal = document.getElementById('modal-proyecto');
const modalVisual = document.getElementById('modal-visual');

function abrirProyecto(tarjeta) {
    const img = tarjeta.querySelector('img');
    modalVisual.textContent = '';

    if (tarjeta.dataset.embed) {
        // Dashboard interactivo de Power BI ("Publicar en la web")
        const marco = document.createElement('iframe');
        marco.src = tarjeta.dataset.embed;
        marco.title = 'Dashboard de ' + tarjeta.querySelector('h3').textContent;
        marco.allowFullscreen = true;
        modalVisual.appendChild(marco);
    } else if (tarjeta.dataset.video) {
        // Video propio (necesita internet; no se guarda para uso sin conexión). La portada es el poster
        const video = document.createElement('video');
        video.controls = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.poster = img.getAttribute('src');
        video.src = tarjeta.dataset.video;
        const aviso = document.createElement('p');
        aviso.className = 'aviso-video';
        aviso.textContent = 'No se pudo cargar el video. Revisa tu conexión.';
        aviso.hidden = true;
        video.addEventListener('error', function () { aviso.hidden = false; });
        modalVisual.append(video, aviso);
    } else {
        // Imagen grande (si la tarjeta no trae data-grande se usa la portada)
        const grande = document.createElement('img');
        grande.alt = img.alt;
        grande.src = tarjeta.dataset.grande || img.getAttribute('src');
        modalVisual.appendChild(grande);
    }

    document.getElementById('modal-chip').textContent = tarjeta.dataset.servicio;
    document.getElementById('modal-titulo').textContent = tarjeta.querySelector('h3').textContent;
    document.getElementById('modal-texto').textContent = tarjeta.dataset.detalle || tarjeta.querySelector('.cuerpo p:not(.techs)').textContent;
    document.getElementById('modal-techs').innerHTML = tarjeta.querySelector('.techs').innerHTML;
    document.getElementById('modal-cotizar').dataset.cotizar = tarjeta.dataset.servicio;
    if (typeof modal.showModal === 'function') modal.showModal();
}

document.getElementById('galeria').addEventListener('click', function (e) {
    const tarjeta = e.target.closest('.proyecto');
    if (tarjeta) abrirProyecto(tarjeta);
});
document.getElementById('galeria').addEventListener('keydown', function (e) {
    const tarjeta = e.target.closest('.proyecto');
    if (tarjeta && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrirProyecto(tarjeta); }
});
document.getElementById('modal-cerrar').addEventListener('click', function () { modal.close(); });
modal.addEventListener('click', function (e) { if (e.target === modal) modal.close(); }); // clic fuera de la ventana
modal.addEventListener('close', function () { modalVisual.textContent = ''; }); // también detiene el video


/* FIN: 5. Portafolio: filtro por servicio y ventana del proyecto */


/* INICIO: 6. Formularios: mensaje y cotización */
const formMensaje = document.getElementById('form-mensaje');
const formCotizacion = document.getElementById('form-cotizacion');
const tabMensaje = document.getElementById('tab-mensaje');
const tabCotizacion = document.getElementById('tab-cotizacion');
const msgForm = document.getElementById('msg-form');

function elegirPestana(cotizacion) {
    formMensaje.hidden = cotizacion;
    formCotizacion.hidden = !cotizacion;
    tabMensaje.classList.toggle('activo', !cotizacion);
    tabMensaje.classList.toggle('secundario', cotizacion);
    tabCotizacion.classList.toggle('activo', cotizacion);
    tabCotizacion.classList.toggle('secundario', !cotizacion);
    decir('', '');
}
tabMensaje.addEventListener('click', function () { elegirPestana(false); });
tabCotizacion.addEventListener('click', function () { elegirPestana(true); });

// Los botones "Cotizar este servicio" abren el formulario con el servicio elegido
document.addEventListener('click', function (e) {
    const boton = e.target.closest('[data-cotizar]');
    if (!boton) return;
    if (modal.open) modal.close();
    document.getElementById('c-servicio').value = boton.dataset.cotizar;
    mostrarSeccion('contacto');
    elegirPestana(true);
    document.getElementById('c-descripcion').focus({ preventScroll: true });
});

function decir(texto, clase) {
    msgForm.textContent = texto;
    msgForm.className = clase || '';
}

const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function nuevoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// Pide permiso de notificaciones justo cuando el cliente envía su primer formulario
async function pedirPermisoSiHaceFalta() {
    if ('Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch (err) { /* sin permiso */ }
    }
}

// Pide a Background Sync que reintente cuando vuelva el internet (Chrome y Edge)
function pedirSyncEnSegundoPlano() {
    navigator.serviceWorker.ready
        .then(function (registro) {
            if ('sync' in registro) return registro.sync.register(SYNC_TAG);
        })
        .catch(function (err) { console.log('No se pudo registrar Background Sync:', err); });
}

// Guarda, y si hay internet envía. Siempre avisa al cliente con una notificación.
async function procesarEnvio(almacen, registro, boton) {
    const nombre = NOMBRE_ENVIO[almacen];
    const guardado = almacen === 'cotizaciones' ? 'guardada' : 'guardado';
    boton.disabled = true;
    try {
        await guardarLocal(almacen, registro);
    } catch (err) {
        decir('No se pudo guardar en este dispositivo. Intenta de nuevo.', 'error');
        boton.disabled = false;
        return false;
    }
    await pedirPermisoSiHaceFalta();

    if (!navigator.onLine) {
        decir('Sin internet: tu ' + nombre + ' quedó ' + guardado + ' y se enviará cuando vuelva la conexión.', 'ok');
        await notificar('NovaFrame · Guardado', 'Tu ' + nombre + ' quedó ' + guardado + ' y se enviará cuando vuelva el internet.', 'guardado-' + registro.uid);
        pedirSyncEnSegundoPlano();
    } else {
        try {
            const enviados = await sincronizarEnvios();
            const este = enviados.find(function (e) { return e.tipo === almacen; });
            decir('Tu ' + nombre + ' se ha enviado correctamente' + (este ? '. Folio ' + este.folio : '') + '.', 'ok');
            await avisarEnvios(enviados);
        } catch (err) {
            console.log('No se pudo enviar ahora:', err);
            decir('No pudimos contactar al servidor. Tu ' + nombre + ' quedó ' + guardado + ' y se enviará después.', 'ok');
            await notificar('NovaFrame · Guardado', 'Tu ' + nombre + ' quedó ' + guardado + ' y se enviará en cuanto sea posible.', 'guardado-' + registro.uid);
            pedirSyncEnSegundoPlano();
        }
    }
    boton.disabled = false;
    mostrarPendientes();
    return true;
}

formMensaje.addEventListener('submit', async function (e) {
    e.preventDefault();
    const nombre = document.getElementById('m-nombre').value.trim();
    const correo = document.getElementById('m-correo').value.trim();
    const telefono = document.getElementById('m-telefono').value.trim();
    const texto = document.getElementById('m-texto').value.trim();

    if (nombre.length < 2) return decir('Escribe tu nombre.', 'error');
    if (!RE_CORREO.test(correo)) return decir('Escribe un correo válido.', 'error');
    if (texto.length < 10) return decir('El mensaje debe tener al menos 10 caracteres.', 'error');

    const ok = await procesarEnvio('mensajes', {
        uid: nuevoId(), nombre: nombre, correo: correo, telefono: telefono, mensaje: texto,
        fecha: new Date().toISOString(), enviado: false
    }, formMensaje.querySelector('button[type="submit"]'));
    if (ok) formMensaje.reset();
});

formCotizacion.addEventListener('submit', async function (e) {
    e.preventDefault();
    const nombre = document.getElementById('c-nombre').value.trim();
    const correo = document.getElementById('c-correo').value.trim();
    const descripcion = document.getElementById('c-descripcion').value.trim();

    if (nombre.length < 2) return decir('Escribe tu nombre.', 'error');
    if (!RE_CORREO.test(correo)) return decir('Escribe un correo válido.', 'error');
    if (descripcion.length < 10) return decir('Describe tu proyecto en al menos 10 caracteres.', 'error');

    const ok = await procesarEnvio('cotizaciones', {
        uid: nuevoId(), nombre: nombre, correo: correo,
        telefono: document.getElementById('c-telefono').value.trim(),
        servicio: document.getElementById('c-servicio').value,
        descripcion: descripcion,
        presupuesto: document.getElementById('c-presupuesto').value,
        entrega: document.getElementById('c-entrega').value,
        fecha: new Date().toISOString(), enviado: false
    }, formCotizacion.querySelector('button[type="submit"]'));
    if (ok) formCotizacion.reset();
});

// No se puede elegir una fecha de entrega que ya pasó
document.getElementById('c-entrega').min = new Date().toLocaleDateString('en-CA');

// Envía lo pendiente al abrir la app y al volver el internet
function sincronizar() {
    if (!navigator.onLine || !('serviceWorker' in navigator)) return;
    sincronizarEnvios()
        .then(function (enviados) { avisarEnvios(enviados); mostrarPendientes(); })
        .catch(function (err) {
            console.log('Sin sincronizar, se reintentará:', err);
            pedirSyncEnSegundoPlano();
        });
}
window.addEventListener('online', sincronizar);


/* FIN: 6. Formularios: mensaje y cotización */


/* INICIO: 7. Instalación de la app */
let eventoInstalacion = null;
const btnInstalar = document.getElementById('btn-instalar');

// El navegador avisa cuando la app se puede instalar
window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    eventoInstalacion = e;
    btnInstalar.hidden = false;
});

btnInstalar.addEventListener('click', function () {
    if (!eventoInstalacion) return;

    eventoInstalacion.prompt();
    eventoInstalacion.userChoice.then(function (resultado) {
        console.log('Resultado de la instalación:', resultado.outcome);
        eventoInstalacion = null;
        btnInstalar.hidden = true;
    });
});

window.addEventListener('appinstalled', function () {
    console.log('Aplicación instalada');
    btnInstalar.hidden = true;
});


/* FIN: 7. Instalación de la app */


/* INICIO: 8. Avisos (notificaciones push del servidor) */
const msgPush = document.getElementById('msg-push');
const btnNotif = document.getElementById('btn-notificaciones');
const btnProbar = document.getElementById('btn-probar');
const estadoAvisos = document.getElementById('estado-avisos');

// Convierte la clave VAPID a Uint8Array (lo pide pushManager.subscribe)
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const salida = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) {
        salida[i] = rawData.charCodeAt(i);
    }
    return salida;
}

function pintarEstado(texto, clase) {
    estadoAvisos.textContent = texto;
    estadoAvisos.className = 'estado-avisos ' + clase;
}

function textoSinServidor() {
    if (!navigator.onLine) return 'Sin internet: los avisos del servidor necesitan conexión.';
    return 'No se pudo contactar al servidor de avisos.';
}

// Muestra el estado real: permiso del navegador + suscripción de este dispositivo
async function actualizarEstadoAvisos() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        pintarEstado('Este navegador no admite avisos. En iPhone instala primero la app (Compartir > Agregar a pantalla de inicio).', 'mal');
        btnNotif.hidden = true;
        return;
    }
    if (Notification.permission === 'denied') {
        pintarEstado('Bloqueados. Permítelos en la configuración del sitio de tu navegador.', 'mal');
        btnNotif.hidden = true;
        btnProbar.hidden = true;
        return;
    }
    const registro = await navigator.serviceWorker.ready;
    const activo = !!(await registro.pushManager.getSubscription());
    pintarEstado(activo ? 'Activados en este dispositivo' : 'Desactivados', activo ? 'bien' : '');
    btnNotif.textContent = activo ? 'Desactivar avisos' : 'Activar avisos';
    btnNotif.className = activo ? 'secundario' : '';
    btnNotif.hidden = false;
    btnProbar.hidden = !activo;
    btnProbar.disabled = !navigator.onLine;
}

async function activarAvisos() {
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') {
        msgPush.textContent = 'No diste permiso, así que los avisos siguen desactivados.';
        return actualizarEstadoAvisos();
    }
    try {
        const registro = await navigator.serviceWorker.ready;
        let suscripcion = await registro.pushManager.getSubscription();
        if (!suscripcion) {
            suscripcion = await registro.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
            });
        }
        const respuesta = await fetch(SERVER_URL + '/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(suscripcion)
        });
        if (!respuesta.ok) throw new Error('El servidor no guardó la suscripción');
        msgPush.textContent = 'Listo. Te avisaremos cuando recibamos tus mensajes y cuando haya promociones.';
    } catch (err) {
        console.log(err);
        msgPush.textContent = textoSinServidor();
    }
    actualizarEstadoAvisos();
}

async function desactivarAvisos() {
    const registro = await navigator.serviceWorker.ready;
    const suscripcion = await registro.pushManager.getSubscription();
    if (suscripcion) {
        try {
            await fetch(SERVER_URL + '/unsubscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ endpoint: suscripcion.endpoint })
            });
        } catch (err) { console.log('El servidor no respondió, se cancela solo aquí'); }
        await suscripcion.unsubscribe();
    }
    msgPush.textContent = 'Avisos desactivados.';
    actualizarEstadoAvisos();
}

// El aviso de ejemplo lo manda el servidor, igual que las promociones reales
async function probarAviso() {
    const registro = await navigator.serviceWorker.ready;
    const suscripcion = await registro.pushManager.getSubscription();
    if (!suscripcion) return actualizarEstadoAvisos();
    try {
        const r = await fetch(SERVER_URL + '/probar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: suscripcion.endpoint })
        });
        msgPush.textContent = r.ok ? 'Aviso enviado desde el servidor. Debe aparecer en unos segundos.'
                                   : 'El servidor no reconoce este dispositivo. Desactiva y vuelve a activar los avisos.';
    } catch (err) {
        msgPush.textContent = textoSinServidor();
    }
}

btnNotif.addEventListener('click', function () {
    if (btnNotif.textContent.startsWith('Desactivar')) desactivarAvisos(); else activarAvisos();
});
btnProbar.addEventListener('click', probarAviso);
window.addEventListener('online', actualizarEstadoAvisos);
window.addEventListener('offline', actualizarEstadoAvisos);
actualizarEstadoAvisos();


/* FIN: 8. Avisos (notificaciones push del servidor) */


/* INICIO: 9. Administrador */
// Con usuario y contraseña. El servidor devuelve un token de sesión que se guarda
// solo mientras la pestaña está abierta (sessionStorage).
const adminLogin = document.getElementById('admin-login');
const adminPanel = document.getElementById('admin-panel');
const msgLogin = document.getElementById('msg-login');
const msgAdmin = document.getElementById('msg-admin');
let datosAdmin = { cotizaciones: [], mensajes: [] };

function leerToken() {
    try { return sessionStorage.getItem('novaframe-admin'); } catch (e) { return null; }
}
function guardarToken(t) {
    try { if (t) sessionStorage.setItem('novaframe-admin', t); else sessionStorage.removeItem('novaframe-admin'); } catch (e) { /* sin sessionStorage */ }
}

// Llamada al servidor con el token. Si la sesión caducó, vuelve al login.
async function llamarApi(ruta, cuerpo) {
    const cabeceras = { 'Content-Type': 'application/json' };
    if (leerToken()) cabeceras.Authorization = 'Bearer ' + leerToken();
    const opciones = cuerpo === undefined ? { headers: cabeceras }
        : { method: 'POST', headers: cabeceras, body: JSON.stringify(cuerpo) };
    const respuesta = await fetch(SERVER_URL + ruta, opciones);
    if (respuesta.status === 401 && leerToken()) {
        guardarToken(null);
        mostrarLogin('Tu sesión caducó. Inicia sesión de nuevo.');
    }
    return respuesta;
}

function mostrarLogin(mensaje) {
    document.body.classList.remove('admin-sesion');
    adminLogin.hidden = false;
    adminPanel.hidden = true;
    msgLogin.textContent = mensaje || '';
}

function abrirAdmin() {
    if (leerToken()) {
        document.body.classList.add('admin-sesion');
        adminLogin.hidden = true;
        adminPanel.hidden = false;
        cargarAdmin();
    } else {
        mostrarLogin('');
    }
}

document.getElementById('form-login').addEventListener('submit', async function (e) {
    e.preventDefault();
    const usuario = document.getElementById('a-usuario').value.trim();
    const clave = document.getElementById('a-clave').value;
    if (!usuario || !clave) { msgLogin.textContent = 'Escribe tu usuario y contraseña.'; return; }
    msgLogin.textContent = 'Entrando...';
    try {
        const respuesta = await fetch(SERVER_URL + '/api/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ usuario: usuario, clave: clave })
        });
        const datos = await respuesta.json().catch(function () { return {}; });
        if (!respuesta.ok) { msgLogin.textContent = datos.error || 'No se pudo iniciar sesión.'; return; }
        guardarToken(datos.token);
        document.getElementById('form-login').reset();
        msgLogin.textContent = '';
        abrirAdmin();
    } catch (err) {
        msgLogin.textContent = navigator.onLine ? 'No se pudo contactar al servidor.' : 'Sin internet: el panel necesita conexión.';
    }
});

document.getElementById('btn-salir').addEventListener('click', async function () {
    try { await llamarApi('/api/logout', {}); } catch (err) { /* sin conexión: se borra solo aquí */ }
    guardarToken(null);
    mostrarLogin('Sesión cerrada.');
});
// Sin botón "Actualizar": el panel se refresca solo cada 30 segundos mientras está abierto
setInterval(function () {
    if (document.body.classList.contains('modo-admin') && !document.getElementById('admin-panel').hidden && navigator.onLine) cargarAdmin(true);
}, 30000);
document.getElementById('filtro-estado').addEventListener('change', pintarAdmin);

async function cargarAdmin(silencioso) {
    msgAdmin.className = '';
    msgAdmin.textContent = silencioso === true ? '' : 'Cargando...';
    try {
        const respuesta = await llamarApi('/api/admin/datos');
        if (!respuesta.ok) return;
        datosAdmin = await respuesta.json();
        msgAdmin.textContent = '';
        pintarAdmin();
    } catch (err) {
        msgAdmin.className = 'error';
        msgAdmin.textContent = navigator.onLine ? 'No se pudo contactar al servidor.' : 'Sin internet: el panel necesita conexión.';
    }
}

function formatearFecha(iso) {
    return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

function lineaDato(etiqueta, valor) {
    const p = document.createElement('p');
    p.className = 'meta';
    p.textContent = etiqueta + ': ' + valor;
    return p;
}

// Crea la tarjeta de una cotización o de un mensaje
function crearRegistro(tipo, r) {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'registro';
    if (r.estado === 'En proceso') tarjeta.classList.add('proceso-estado');
    if (r.estado === 'Terminada' || r.estado === 'Atendido') tarjeta.classList.add('terminada');

    const cab = document.createElement('div');
    cab.className = 'cabecera';
    const folio = document.createElement('span');
    folio.className = 'folio';
    folio.textContent = r.folio;
    const fecha = document.createElement('span');
    fecha.className = 'fecha';
    fecha.textContent = formatearFecha(r.fecha);
    cab.append(folio, fecha);
    tarjeta.appendChild(cab);

    const quien = document.createElement('p');
    quien.textContent = r.nombre + ' · ' + r.correo + (r.telefono ? ' · ' + r.telefono : '');
    tarjeta.appendChild(quien);

    if (tipo === 'cotizaciones') {
        tarjeta.appendChild(lineaDato('Servicio', r.servicio));
        tarjeta.appendChild(lineaDato('Presupuesto', r.presupuesto));
        if (r.entrega) tarjeta.appendChild(lineaDato('Entrega deseada', r.entrega));
        const desc = document.createElement('p');
        desc.textContent = r.descripcion;
        tarjeta.appendChild(desc);
    } else {
        const msg = document.createElement('p');
        msg.textContent = r.mensaje;
        tarjeta.appendChild(msg);
    }

    const acciones = document.createElement('div');
    acciones.className = 'acciones';

    const opciones = tipo === 'cotizaciones' ? ['Nueva', 'En proceso', 'Terminada'] : ['Nuevo', 'Atendido'];
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Estado de ' + r.folio);
    opciones.forEach(function (estado) {
        const op = document.createElement('option');
        op.value = estado;
        op.textContent = estado;
        op.selected = estado === r.estado;
        select.appendChild(op);
    });
    select.addEventListener('change', function () { cambiarEstadoAdmin(tipo, r.uid, select.value); });

    const borrar = document.createElement('button');
    borrar.className = 'peligro';
    borrar.textContent = 'Eliminar';
    borrar.addEventListener('click', function () {
        if (confirm('¿Eliminar ' + r.folio + '? No se puede deshacer.')) eliminarAdmin(tipo, r.uid);
    });

    acciones.append(select, borrar);
    tarjeta.appendChild(acciones);
    return tarjeta;
}

function pintarAdmin() {
    const cot = datosAdmin.cotizaciones || [];
    const msgs = datosAdmin.mensajes || [];

    document.getElementById('cont-nuevas').textContent = cot.filter(function (c) { return c.estado === 'Nueva'; }).length;
    document.getElementById('cont-proceso').textContent = cot.filter(function (c) { return c.estado === 'En proceso'; }).length;
    document.getElementById('cont-terminadas').textContent = cot.filter(function (c) { return c.estado === 'Terminada'; }).length;
    document.getElementById('cont-mensajes').textContent = msgs.filter(function (m) { return m.estado === 'Nuevo'; }).length;

    const filtro = document.getElementById('filtro-estado').value;
    const listaC = document.getElementById('lista-cotizaciones');
    const listaM = document.getElementById('lista-mensajes');
    listaC.textContent = '';
    listaM.textContent = '';

    const visibles = cot.filter(function (c) { return filtro === 'todas' || c.estado === filtro; });
    visibles.forEach(function (c) { listaC.appendChild(crearRegistro('cotizaciones', c)); });
    msgs.forEach(function (m) { listaM.appendChild(crearRegistro('mensajes', m)); });

    if (visibles.length === 0) listaC.innerHTML = '<p class="vacio">No hay cotizaciones para mostrar.</p>';
    if (msgs.length === 0) listaM.innerHTML = '<p class="vacio">No hay mensajes todavía.</p>';
}

async function cambiarEstadoAdmin(tipo, uid, estado) {
    try {
        const r = await llamarApi('/api/admin/estado', { tipo: tipo, uid: uid, estado: estado });
        if (r.ok) {
            const reg = datosAdmin[tipo].find(function (x) { return x.uid === uid; });
            if (reg) reg.estado = estado;
        }
    } catch (err) {
        msgAdmin.className = 'error';
        msgAdmin.textContent = 'No se pudo guardar el cambio (sin conexión).';
    }
    pintarAdmin();
}

async function eliminarAdmin(tipo, uid) {
    try {
        const r = await llamarApi('/api/admin/eliminar', { tipo: tipo, uid: uid });
        if (r.ok) datosAdmin[tipo] = datosAdmin[tipo].filter(function (x) { return x.uid !== uid; });
    } catch (err) {
        msgAdmin.className = 'error';
        msgAdmin.textContent = 'No se pudo eliminar (sin conexión).';
    }
    pintarAdmin();
}


/* FIN: 9. Administrador */


/* INICIO: 10. Sección inicial */
// Al tocar un aviso se abre en #contacto; también se puede entrar directo a #admin
mostrarSeccion(location.hash.replace('#', '') || 'inicio');

/* FIN: 10. Sección inicial */
