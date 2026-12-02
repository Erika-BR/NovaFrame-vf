// ====================================================
// Servidor - NovaFrame PWA
// - Sirve los archivos de la PWA
// - Recibe mensajes y cotizaciones de los clientes
// - Login de administrador para ver y gestionar lo recibido
// - Manda notificaciones push (librería web-push)
// ====================================================

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const webpush = require('web-push');

const PORT = process.env.PORT || 3000;

// Clave pública VAPID (la misma que está en js/app.js)
const VAPID_PUBLIC_KEY = 'BB5YeRiFW1ucraHZyr74SzagjE-MkmG0uA5YDBjTuuQVIVtoEnKsGipX7ytew5_zHo5fJupKkF6gRWqTldCOOR0';

// Los secretos NO van en el código. En local se leen de server/.env;
// en Render se escriben en Environment (VAPID_PRIVATE_KEY, ADMIN_USUARIO, ADMIN_CLAVE).
try {
    fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(function (linea) {
        const m = linea.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
        if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    });
} catch (e) { /* sin .env: se usan las variables de entorno */ }

const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const ADMIN_USUARIO = process.env.ADMIN_USUARIO;
const ADMIN_CLAVE = process.env.ADMIN_CLAVE;

webpush.setVapidDetails('mailto:3523110162@uth.edu.mx', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// ---------- Archivos donde se guardan los datos ----------
const ARCHIVO_SUBS = path.join(__dirname, 'suscripciones.json');
const ARCHIVO_DATOS = path.join(__dirname, 'datos.json');

function leerJSON(archivo, porDefecto) {
    try { return JSON.parse(fs.readFileSync(archivo, 'utf8')); } catch (err) { return porDefecto; }
}
function guardarJSON(archivo, objeto) {
    fs.writeFileSync(archivo, JSON.stringify(objeto, null, 2));
}
const leerSubs = function () { return leerJSON(ARCHIVO_SUBS, []); };
const leerDatos = function () {
    const d = leerJSON(ARCHIVO_DATOS, {});
    d.cotizaciones = d.cotizaciones || [];
    d.mensajes = d.mensajes || [];
    return d;
};

// ---------- Reglas de validación ----------
const SERVICIOS = ['Producción audiovisual', 'VFX', 'Experiencia inmersiva', 'Análisis de datos'];
const PRESUPUESTOS = ['Menos de $10,000', '$10,000 a $30,000', '$30,000 a $80,000', 'Más de $80,000', 'Aún no lo sé'];
const ESTADOS = { cotizaciones: ['Nueva', 'En proceso', 'Terminada'], mensajes: ['Nuevo', 'Atendido'] };
const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_UID = /^[0-9a-zA-Z-]{8,64}$/;

function texto(valor, max) {
    return String(valor == null ? '' : valor).trim().slice(0, max);
}

// Devuelven el registro limpio, o null si algo no es válido
function limpiarMensaje(d) {
    const r = { nombre: texto(d.nombre, 80), correo: texto(d.correo, 120), telefono: texto(d.telefono, 30), mensaje: texto(d.mensaje, 1000) };
    if (r.nombre.length < 2 || !RE_CORREO.test(r.correo) || r.mensaje.length < 10) return null;
    return r;
}
function limpiarCotizacion(d) {
    const r = {
        nombre: texto(d.nombre, 80),
        correo: texto(d.correo, 120),
        telefono: texto(d.telefono, 30),
        servicio: texto(d.servicio, 60),
        descripcion: texto(d.descripcion, 1000),
        presupuesto: texto(d.presupuesto, 40),
        entrega: texto(d.entrega, 10)
    };
    if (r.nombre.length < 2 || !RE_CORREO.test(r.correo) || r.descripcion.length < 10) return null;
    if (SERVICIOS.indexOf(r.servicio) === -1 || PRESUPUESTOS.indexOf(r.presupuesto) === -1) return null;
    if (r.entrega !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(r.entrega)) return null;
    return r;
}

// ---------- Utilidades HTTP ----------
const TIPOS = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript',
    '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.ico': 'image/x-icon'
};
const CARPETA_PWA = path.join(__dirname, '..');

function enviarJSON(res, codigo, objeto) {
    res.writeHead(codigo, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    res.end(JSON.stringify(objeto));
}

function leerCuerpo(req, callback) {
    let cuerpo = '';
    let demasiadoGrande = false;
    req.on('data', function (trozo) {
        cuerpo += trozo;
        if (cuerpo.length > 64000) demasiadoGrande = true;
    });
    req.on('end', function () {
        try {
            if (demasiadoGrande) throw new Error('Petición demasiado grande');
            callback(JSON.parse(cuerpo || '{}'));
        } catch (err) {
            callback(null);
        }
    });
}

// Límite sencillo de peticiones por IP (evita spam y adivinar la contraseña)
const contadores = {};
function superaLimite(req, clave, maximo, ventanaMs) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
    const id = clave + ':' + ip;
    const ahora = Date.now();
    let c = contadores[id];
    if (!c || ahora - c.desde > ventanaMs) c = contadores[id] = { n: 0, desde: ahora };
    c.n++;
    return c.n > maximo;
}
function reiniciarLimite(req, clave) {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
    delete contadores[clave + ':' + ip];
}

// ---------- Notificaciones push ----------
// Devuelve true si el aviso salió. Si la suscripción caducó (404/410) se elimina.
async function enviarPush(endpoint, aviso) {
    if (typeof endpoint !== 'string') return false;
    const sub = leerSubs().find(function (s) { return s.endpoint === endpoint; });
    if (!sub) return false;
    try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(aviso));
        return true;
    } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
            guardarJSON(ARCHIVO_SUBS, leerSubs().filter(function (s) { return s.endpoint !== endpoint; }));
        }
        console.log('Error al enviar push:', err.statusCode || err.message);
        return false;
    }
}

// ---------- Login de administrador ----------
const sesiones = {};                       // token -> momento en que caduca
const DURACION_SESION = 4 * 60 * 60 * 1000; // 4 horas

function iguales(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}
function autorizado(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const caduca = sesiones[token];
    if (!caduca || caduca < Date.now()) { delete sesiones[token]; return false; }
    return true;
}

// ---------- Recibir mensajes y cotizaciones ----------
function siguienteFolio(lista, prefijo) {
    let max = 0;
    lista.forEach(function (r) { max = Math.max(max, parseInt(String(r.folio).slice(-4), 10) || 0); });
    return prefijo + '-' + String(max + 1).padStart(4, '0');
}

function recibir(tipo, limpiar, prefijo, nombreAviso, res, d) {
    const limpio = d && limpiar(d);
    if (!limpio || !RE_UID.test(String(d.uid))) {
        enviarJSON(res, 400, { error: 'Datos inválidos' });
        return;
    }
    const datos = leerDatos();
    const lista = datos[tipo];
    // Si ya se había recibido (reintento), se responde igual sin duplicar
    const existente = lista.find(function (r) { return r.uid === d.uid; });
    if (existente) {
        enviarJSON(res, 200, { ok: true, folio: existente.folio, push: false });
        return;
    }
    const registro = Object.assign({
        uid: d.uid,
        folio: siguienteFolio(lista, prefijo),
        estado: ESTADOS[tipo][0],
        fecha: new Date().toISOString()
    }, limpio);
    lista.unshift(registro);
    if (lista.length > 1000) lista.length = 1000;
    guardarJSON(ARCHIVO_DATOS, datos);
    console.log('Recibido', registro.folio, 'de', registro.nombre);

    enviarPush(d.endpoint, {
        titulo: 'NovaFrame · Enviado',
        mensaje: 'Tu ' + nombreAviso + ' se ha enviado correctamente. Folio ' + registro.folio + '.',
        tag: 'envio-' + registro.folio,
        url: './index.html#contacto'
    }).then(function (salio) {
        enviarJSON(res, 201, { ok: true, folio: registro.folio, push: salio });
    });
}

// ====================================================
// Rutas
// ====================================================
const servidor = http.createServer(function (req, res) {
    const ruta = req.url.split('?')[0];

    if (req.method === 'OPTIONS') { enviarJSON(res, 204, {}); return; }

    // ----- Suscripciones push -----
    if (req.method === 'POST' && ruta === '/subscribe') {
        leerCuerpo(req, function (sub) {
            if (!sub || typeof sub.endpoint !== 'string' || !sub.keys) {
                enviarJSON(res, 400, { error: 'Suscripción inválida' });
                return;
            }
            const lista = leerSubs();
            if (!lista.some(function (s) { return s.endpoint === sub.endpoint; })) {
                lista.push({ endpoint: sub.endpoint, keys: sub.keys });
                guardarJSON(ARCHIVO_SUBS, lista);
            }
            console.log('Suscripciones guardadas:', lista.length);
            enviarJSON(res, 201, { ok: true });
        });
        return;
    }

    if (req.method === 'POST' && ruta === '/unsubscribe') {
        leerCuerpo(req, function (d) {
            if (!d || typeof d.endpoint !== 'string') { enviarJSON(res, 400, { error: 'Falta el endpoint' }); return; }
            guardarJSON(ARCHIVO_SUBS, leerSubs().filter(function (s) { return s.endpoint !== d.endpoint; }));
            enviarJSON(res, 200, { ok: true });
        });
        return;
    }

    // Aviso de ejemplo: así se vería una promoción de la agencia
    if (req.method === 'POST' && ruta === '/probar') {
        leerCuerpo(req, async function (d) {
            const sub = d && leerSubs().find(function (s) { return s.endpoint === d.endpoint; });
            if (!sub) { enviarJSON(res, 404, { error: 'Dispositivo no suscrito' }); return; }
            const salio = await enviarPush(d.endpoint, {
                titulo: 'NovaFrame · Promoción',
                mensaje: 'Pide tu cotización este mes y recibe 15% de descuento en tu primer spot (ejemplo).',
                tag: 'promo',
                url: './index.html#contacto'
            });
            enviarJSON(res, salio ? 200 : 502, salio ? { ok: true } : { error: 'No se pudo enviar' });
        });
        return;
    }

    // ----- Clientes: enviar mensaje o cotización -----
    if (req.method === 'POST' && (ruta === '/api/mensaje' || ruta === '/api/cotizacion')) {
        if (superaLimite(req, 'envios', 30, 60 * 60 * 1000)) {
            enviarJSON(res, 429, { error: 'Demasiados envíos. Intenta más tarde.' });
            return;
        }
        leerCuerpo(req, function (d) {
            if (ruta === '/api/mensaje') recibir('mensajes', limpiarMensaje, 'MSG', 'mensaje', res, d);
            else recibir('cotizaciones', limpiarCotizacion, 'COT', 'cotización', res, d);
        });
        return;
    }

    // ----- Administrador -----
    if (req.method === 'POST' && ruta === '/api/login') {
        if (!ADMIN_USUARIO || !ADMIN_CLAVE) {
            enviarJSON(res, 503, { error: 'El administrador no está configurado en el servidor.' });
            return;
        }
        if (superaLimite(req, 'login', 5, 15 * 60 * 1000)) {
            enviarJSON(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
            return;
        }
        leerCuerpo(req, function (d) {
            const bien = d && iguales(d.usuario, ADMIN_USUARIO) & iguales(d.clave, ADMIN_CLAVE);
            if (!bien) { enviarJSON(res, 401, { error: 'Usuario o contraseña incorrectos' }); return; }
            reiniciarLimite(req, 'login');
            const token = crypto.randomBytes(24).toString('hex');
            sesiones[token] = Date.now() + DURACION_SESION;
            enviarJSON(res, 200, { token: token });
        });
        return;
    }

    if (ruta.startsWith('/api/admin/') || ruta === '/api/logout') {
        if (!autorizado(req)) { enviarJSON(res, 401, { error: 'Sesión no válida' }); return; }

        if (req.method === 'GET' && ruta === '/api/admin/datos') {
            enviarJSON(res, 200, leerDatos());
            return;
        }
        if (req.method === 'POST' && ruta === '/api/logout') {
            delete sesiones[String(req.headers.authorization || '').replace(/^Bearer /, '')];
            enviarJSON(res, 200, { ok: true });
            return;
        }
        if (req.method === 'POST' && (ruta === '/api/admin/estado' || ruta === '/api/admin/eliminar')) {
            leerCuerpo(req, function (d) {
                if (!d || !ESTADOS[d.tipo]) { enviarJSON(res, 400, { error: 'Datos inválidos' }); return; }
                const datos = leerDatos();
                const lista = datos[d.tipo];
                const pos = lista.findIndex(function (r) { return r.uid === d.uid; });
                if (pos === -1) { enviarJSON(res, 404, { error: 'No existe' }); return; }
                if (ruta === '/api/admin/estado') {
                    if (ESTADOS[d.tipo].indexOf(d.estado) === -1) { enviarJSON(res, 400, { error: 'Estado inválido' }); return; }
                    lista[pos].estado = d.estado;
                } else {
                    lista.splice(pos, 1);
                }
                guardarJSON(ARCHIVO_DATOS, datos);
                enviarJSON(res, 200, { ok: true });
            });
            return;
        }
        enviarJSON(res, 404, { error: 'No encontrado' });
        return;
    }

    // ----- Archivos de la PWA -----
    if (req.method === 'GET') {
        let pedido = ruta === '/' ? '/index.html' : ruta;
        let archivo;
        try {
            archivo = path.join(CARPETA_PWA, path.normalize(decodeURIComponent(pedido)));
        } catch (e) {
            res.writeHead(400); res.end('Petición inválida'); return;
        }
        // No se puede salir de la carpeta de la PWA ni leer /server
        if (!archivo.startsWith(CARPETA_PWA) || archivo.startsWith(__dirname)) {
            res.writeHead(403); res.end('Prohibido'); return;
        }
        fs.stat(archivo, function (err, info) {
            if (err || !info.isFile()) { res.writeHead(404); res.end('No encontrado'); return; }
            const cabeceras = {
                'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream',
                'X-Content-Type-Options': 'nosniff',
                'Accept-Ranges': 'bytes'
            };
            // Los videos se piden por partes (Range): se envía solo el pedazo que el navegador necesita
            const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
            if (rango && (rango[1] || rango[2])) {
                let inicio = rango[1] === '' ? Math.max(info.size - Number(rango[2]), 0) : Number(rango[1]);
                let fin = rango[1] === '' || rango[2] === '' ? info.size - 1 : Math.min(Number(rango[2]), info.size - 1);
                if (inicio > fin || inicio >= info.size) {
                    res.writeHead(416, { 'Content-Range': 'bytes */' + info.size });
                    res.end();
                    return;
                }
                cabeceras['Content-Range'] = 'bytes ' + inicio + '-' + fin + '/' + info.size;
                cabeceras['Content-Length'] = fin - inicio + 1;
                res.writeHead(206, cabeceras);
                fs.createReadStream(archivo, { start: inicio, end: fin }).pipe(res);
                return;
            }
            cabeceras['Content-Length'] = info.size;
            res.writeHead(200, cabeceras);
            fs.createReadStream(archivo).pipe(res);
        });
        return;
    }

    res.writeHead(405);
    res.end();
});

servidor.listen(PORT, function () {
    console.log('NovaFrame: PWA y servidor en http://localhost:' + PORT);
    console.log('Administrador ' + (ADMIN_USUARIO && ADMIN_CLAVE ? 'configurado' : 'SIN configurar (define ADMIN_USUARIO y ADMIN_CLAVE)'));
});
