// H3b (DT-115): sesión del navegador con cookie HttpOnly (id aleatorio + JWT cifrado en SesionNavegador).
// Inicio por Bearer, uso con cookie + X-SIP-Solicitud (+ Origin), modos mixto/cookie, salir borra la
// sesión en el back y la cookie, cookie sin sesión o rechazada por CAO → 401 y se borra.
process.env.NODE_ENV = 'test';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.CATI_BASE_URL = 'http://cati.test';
process.env.CATI_API_KEY = 'CLAVE-PRUEBA-XYZ';

const { describe, it, afterEach, after, mock } = require('node:test');
const assert  = require('node:assert/strict');
const express = require('express');

const { crearAutenticacion }  = require('../../src/infrastructure/http/middlewares/autenticacion');
const errorHandler            = require('../../src/infrastructure/http/middlewares/errorHandler');
const controller              = require('../../src/application/auth/auth.controller');
const caoAuthClient           = require('../../src/infrastructure/cao/caoAuthClient');
const { NOMBRE_COOKIE, leerCookieSesion } = require('../../src/infrastructure/http/cookieSesion');
const { usarServicioSesion }  = require('../../src/infrastructure/http/sesionesNavegador');
const { crearServicioSesion, hashId } = require('../../src/application/auth/sesionNavegador.service');
const { crearCifrador }       = require('../../src/infrastructure/seguridad/cifradorSesion');
const crypto = require('node:crypto');

// Repositorio falso en memoria (mismo contrato que sesionNavegador.repository).
function repoFalso() {
  const filas = new Map();
  return {
    filas,
    async crear(s) { filas.set(s.idHash, { ...s }); },
    async obtener(h) { return filas.has(h) ? { ...filas.get(h) } : null; },
    async tocar(h, ahora) { if (filas.has(h)) filas.get(h).ultimoUso = ahora; },
    async eliminar(h) { filas.delete(h); },
    async eliminarVencidas() {},
  };
}
const repo = repoFalso();
const servicio = crearServicioSesion({
  repo, cifrador: crearCifrador(crypto.randomBytes(32)), inactividadMin: 30, maximaHoras: 10, registrar: () => {},
});
usarServicioSesion(servicio);
const ORIGEN_SWA = 'https://swa-dev.example.net';

const fetchReal = globalThis.fetch;
let contador = 0;
const nuevoJwt = () => {
  contador += 1;
  return `h.${Buffer.from(JSON.stringify({ user: '900001', n: contador })).toString('base64url')}.cookie${contador}`;
};
const cuerpoCao = JSON.stringify({
  user: '900001', username: 'USUARIO PRUEBA',
  perfiles: [{ cod_perfil: 'TIENDA-EST', permisos: ['PLA009'] }], tiendas: [],
});
const caoOk = () => mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, text: async () => cuerpoCao }));
const caoRechaza = () => mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 401, text: async () => '{}' }));

function crearApp(transporte) {
  const app = express();
  const router = express.Router();
  router.use(crearAutenticacion({ transporte: () => transporte, origenes: () => [ORIGEN_SWA], sesiones: () => servicio }));
  router.post('/auth/sesion', controller.iniciarSesion);
  router.get('/auth/sesion', controller.obtenerSesion);
  router.post('/auth/salir', controller.cerrarSesion);
  app.use('/api/v1', router);
  app.use(errorHandler);
  return app;
}

function levantar(transporte) {
  const servidor = crearApp(transporte).listen(0);
  const base = () => `http://127.0.0.1:${servidor.address().port}/api/v1`;
  const pedir = (ruta, { metodo = 'GET', bearer, cookie, csrf = true, origen } = {}) => {
    const headers = {};
    if (origen) headers.Origin = origen;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (cookie) headers.Cookie = `otra=1; ${NOMBRE_COOKIE}=${cookie}`;
    if (csrf) headers['X-SIP-Solicitud'] = '1';
    return fetchReal(`${base()}${ruta}`, { method: metodo, headers });
  };
  return { servidor, pedir };
}

const setCookie = (res) => res.headers.getSetCookie().find((c) => c.startsWith(`${NOMBRE_COOKIE}=`));
const idDe = (res) => setCookie(res).split(';')[0].slice(NOMBRE_COOKIE.length + 1);

describe('H3b cookie de sesión — modo mixto', () => {
  const { servidor, pedir } = levantar('mixto');
  afterEach(() => mock.restoreAll());
  after(() => servidor.close());

  async function abrir(token = nuevoJwt()) {
    const res = await pedir('/auth/sesion', { metodo: 'POST', bearer: token, csrf: false });
    assert.equal(res.status, 200);
    return { id: idDe(res), token, res };
  }

  it('POST /auth/sesion con Bearer: usuario + cookie __Host- con id opaco (no el JWT), HttpOnly, Secure, Strict', async () => {
    caoOk();
    const { id, token, res } = await abrir();
    assert.equal((await res.json()).numeroEmpleado, '900001');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const c = setCookie(res);
    assert.match(c, /HttpOnly/);
    assert.match(c, /Secure/);
    assert.match(c, /SameSite=Strict/);
    assert.match(c, /Path=\//);
    assert.doesNotMatch(c, /Domain=|Max-Age|Expires/i, 'cookie de sesión del navegador');
    assert.ok(!c.includes(token), 'la cookie no lleva el JWT');
    assert.ok(id.length >= 43);
    const fila = repo.filas.get(hashId(id));
    assert.ok(fila, 'se guarda el hash del id');
    assert.ok(!repo.filas.has(id), 'nunca el id en claro');
    assert.ok(!fila.tokenCifrado.includes(token), 'el token va cifrado');
  });

  it('POST /auth/sesion sin Bearer → 401 aunque traiga cookie', async () => {
    caoOk();
    const { id } = await abrir();
    const res = await pedir('/auth/sesion', { metodo: 'POST', cookie: id });
    assert.equal(res.status, 401);
  });

  it('con la cookie y X-SIP-Solicitud: 1 la sesión funciona', async () => {
    caoOk();
    const { id } = await abrir();
    const res = await pedir('/auth/sesion', { cookie: id });
    assert.equal(res.status, 200);
  });

  it('con la cookie y sin X-SIP-Solicitud → 403 sin consultar a CAO (CSRF)', async () => {
    caoOk();
    const { id } = await abrir();
    const fetchMock = caoOk();
    const res = await pedir('/auth/sesion', { cookie: id, csrf: false });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, 'FORBIDDEN');
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it('Origin ajeno → 403; Origin de la SWA → 200', async () => {
    caoOk();
    const { id } = await abrir();
    assert.equal((await pedir('/auth/sesion', { cookie: id, origen: 'https://otro.example' })).status, 403);
    assert.equal((await pedir('/auth/sesion', { cookie: id, origen: ORIGEN_SWA })).status, 200);
  });

  it('cookie con un id que no existe → 401 y se borra la cookie', async () => {
    caoOk();
    const res = await pedir('/auth/sesion', { cookie: 'id-inventado' });
    assert.equal(res.status, 401);
    assert.match(setCookie(res) ?? '', /Expires=Thu, 01 Jan 1970/);
  });

  it('en modo mixto el Bearer manda sobre la cookie (Postman con la cookie en su jar)', async () => {
    caoOk();
    const { id } = await abrir();
    const res = await pedir('/auth/sesion', { bearer: nuevoJwt(), cookie: id, csrf: false });
    assert.equal(res.status, 200);
  });

  it('en modo mixto el Bearer sigue sirviendo en el resto de rutas (Postman)', async () => {
    caoOk();
    const res = await pedir('/auth/sesion', { bearer: nuevoJwt(), csrf: false });
    assert.equal(res.status, 200);
  });

  it('sesión cuyo token CAO rechaza → 401, se borra la cookie y la fila', async () => {
    caoOk();
    const { id } = await abrir();
    mock.restoreAll();
    caoRechaza();
    // La validación correcta quedó en caché 2 min: se revoca localmente para forzar la consulta.
    const sesion = await servicio.resolver(id);
    caoAuthClient.revocarSesionLocal(sesion.token);
    const res = await pedir('/auth/sesion', { cookie: id });
    assert.equal(res.status, 401);
    assert.match(setCookie(res) ?? '', /Expires=Thu, 01 Jan 1970/);
    await new Promise((r) => setImmediate(r));
    assert.ok(!repo.filas.has(hashId(id)));
  });

  it('POST /auth/salir borra la fila y la cookie; la cookie copiada ya no sirve', async () => {
    caoOk();
    const { id } = await abrir();
    const salir = await pedir('/auth/salir', { metodo: 'POST', cookie: id });
    assert.equal(salir.status, 204);
    assert.match(setCookie(salir) ?? '', /Expires=Thu, 01 Jan 1970/);
    assert.ok(!repo.filas.has(hashId(id)));
    const despues = await pedir('/auth/sesion', { cookie: id });
    assert.equal(despues.status, 401);
  });

  it('un nuevo inicio cierra la sesión de la cookie anterior y revoca su token si es otro', async () => {
    caoOk();
    const anterior = await abrir();
    const nuevo = nuevoJwt();
    const espia = mock.method(caoAuthClient, 'revocarSesionLocal');
    const res = await fetchReal(`http://127.0.0.1:${servidor.address().port}/api/v1/auth/sesion`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${nuevo}`, Cookie: `${NOMBRE_COOKIE}=${anterior.id}` },
    });
    assert.equal(res.status, 200);
    assert.ok(!repo.filas.has(hashId(anterior.id)));
    assert.deepEqual(espia.mock.calls.map((c) => c.arguments[0]), [anterior.token]);
  });
});

describe('H3b cookie de sesión — modo cookie', () => {
  const { servidor, pedir } = levantar('cookie');
  afterEach(() => mock.restoreAll());
  after(() => servidor.close());

  it('el Bearer ya no sirve fuera de POST /auth/sesion', async () => {
    const fetchMock = caoOk();
    const res = await pedir('/auth/sesion', { bearer: nuevoJwt(), csrf: false });
    assert.equal(res.status, 401);
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it('en modo cookie un Bearer no salta la revisión CSRF de la cookie', async () => {
    caoOk();
    const inicio = await pedir('/auth/sesion', { metodo: 'POST', bearer: nuevoJwt(), csrf: false });
    const res = await pedir('/auth/sesion', { bearer: nuevoJwt(), cookie: idDe(inicio), csrf: false });
    assert.equal(res.status, 403);
  });

  it('el inicio de sesión sigue aceptando Bearer', async () => {
    caoOk();
    const res = await pedir('/auth/sesion', { metodo: 'POST', bearer: nuevoJwt(), csrf: false });
    assert.equal(res.status, 200);
    assert.ok(setCookie(res));
  });

  it('la cookie con el header funciona', async () => {
    caoOk();
    const inicio = await pedir('/auth/sesion', { metodo: 'POST', bearer: nuevoJwt(), csrf: false });
    const res = await pedir('/auth/sesion', { cookie: idDe(inicio) });
    assert.equal(res.status, 200);
  });
});

describe('leerCookieSesion', () => {
  it('encuentra la cookie entre otras y devuelve null si falta o viene vacía', () => {
    assert.equal(leerCookieSesion({ headers: { cookie: `a=1; ${NOMBRE_COOKIE}=xyz; b=2` } }), 'xyz');
    assert.equal(leerCookieSesion({ headers: { cookie: 'a=1; sip_sesion=xyz' } }), null);
    assert.equal(leerCookieSesion({ headers: { cookie: `${NOMBRE_COOKIE}=` } }), null);
    assert.equal(leerCookieSesion({ headers: {} }), null);
  });
});
