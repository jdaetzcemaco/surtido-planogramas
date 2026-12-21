// Sección 6 del ARRANQUE-REMEDIACION-SIP (6.1, 6.2, 6.4): logout del lado de SIP y sesión de CATI.
process.env.NODE_ENV = 'test';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.CATI_BASE_URL = 'http://cati.test';
process.env.CATI_API_KEY = 'CLAVE-PRUEBA-XYZ';

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const caoAuthClient = require('../../src/infrastructure/cao/caoAuthClient');
const tokenManager  = require('../../src/infrastructure/cati/tokenManager');
const { cerrarSesion } = require('../../src/application/auth/auth.controller');
const { ejecutarConContexto } = require('../../src/infrastructure/http/contextoSolicitud');

let contador = 0;
const nuevoJwt = (payload = { user: '900001' }) => {
  contador += 1;
  return `h.${Buffer.from(JSON.stringify({ ...payload, n: contador })).toString('base64url')}.salir${contador}`;
};
const cuerpoCao = JSON.stringify({
  user: '900001', username: 'USUARIO PRUEBA',
  perfiles: [{ cod_perfil: 'TIENDA-EST', permisos: ['PLA009'] }], tiendas: [],
});
const respuestaCaoOk = { ok: true, status: 200, text: async () => cuerpoCao };
const esperarTick = () => new Promise((r) => setImmediate(r));

// Ejecuta el controller de logout como lo hace la app: dentro del contexto de la solicitud.
function salir(token) {
  let status;
  const res = { status(s) { status = s; return this; }, end() {}, clearCookie() {} };
  ejecutarConContexto({ tokenCAO: token, usuario: {} }, () => cerrarSesion({}, res));
  return status;
}

describe('6.1 POST /auth/salir: el token deja de servir en SIP', () => {
  afterEach(() => mock.restoreAll());

  it('después de salir, validarToken responde 401 sin consultar a CAO', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => respuestaCaoOk);
    const token = nuevoJwt();

    const usuario = await caoAuthClient.validarToken(token);
    assert.equal(usuario.numeroEmpleado, '900001');
    assert.equal(fetchMock.mock.calls.length, 1);

    assert.equal(salir(token), 204);

    const err = await caoAuthClient.validarToken(token).then(() => null, (e) => e);
    assert.equal(err.status, 401);
    assert.equal(err.code, 'UNAUTHORIZED');
    assert.equal(fetchMock.mock.calls.length, 1, 'no volvió a CAO: la caché se borró y el token está revocado');
  });

  it('un token revocado no envía keepalive a CAO', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 204 }));
    const token = nuevoJwt();
    caoAuthClient.revocarSesionLocal(token);
    await caoAuthClient.mantenerSesionActiva(token);
    assert.equal(fetchMock.mock.calls.length, 0);
  });

  it('revocar un token no afecta a otro token', async () => {
    mock.method(globalThis, 'fetch', async () => respuestaCaoOk);
    const a = nuevoJwt();
    const b = nuevoJwt();
    caoAuthClient.revocarSesionLocal(a);
    const usuario = await caoAuthClient.validarToken(b);
    assert.equal(usuario.numeroEmpleado, '900001');
  });

  it('revocarSesionLocal ignora valores vacíos sin lanzar', () => {
    assert.doesNotThrow(() => caoAuthClient.revocarSesionLocal(undefined));
    assert.doesNotThrow(() => caoAuthClient.revocarSesionLocal(''));
  });
});

describe('6.2 y 6.4 exchange de CATI: forma documentada y revocación del refreshToken', () => {
  afterEach(() => mock.restoreAll());

  const envoltorio = (datos, extra = {}) => ({
    ok: true, status: 200,
    json: async () => ({ success: true, message: null, data: datos, errors: null, traceId: null, statusCode: 200, ...extra }),
  });

  function falsearFetch(responder) {
    const llamadas = [];
    mock.method(globalThis, 'fetch', async (url, init) => { llamadas.push({ url, init }); return responder(url, init); });
    return llamadas;
  }

  it('toma el accessToken de data y revoca el refreshToken con POST /Auth/logout', async () => {
    const llamadas = falsearFetch((url) => (url.endsWith('/Auth/exchange')
      ? envoltorio({ accessToken: 'acc.tok.en', refreshToken: 'REFRESH-FICTICIO' })
      : { ok: true, status: 200 }));

    const token = nuevoJwt();
    const acceso = await ejecutarConContexto({ tokenCAO: token, usuario: {} }, () => tokenManager.obtenerAccessToken());
    await esperarTick();

    assert.equal(acceso, 'acc.tok.en');
    const logout = llamadas.find((l) => l.url.endsWith('/Auth/logout'));
    assert.ok(logout, 'se llamó a /Auth/logout');
    assert.equal(logout.init.method, 'POST');
    assert.deepEqual(JSON.parse(logout.init.body), { refreshToken: 'REFRESH-FICTICIO' });
    assert.equal(llamadas.filter((l) => l.url.includes('/Auth/refresh')).length, 0, 'nunca usa refresh');
  });

  it('si la revocación falla, el exchange sigue funcionando y el log no trae el token', async () => {
    const aviso = mock.method(console, 'warn', () => {});
    falsearFetch((url) => (url.endsWith('/Auth/exchange')
      ? envoltorio({ accessToken: 'acc.tok.en', refreshToken: 'REFRESH-FICTICIO' })
      : Promise.reject(new TypeError('fetch failed'))));

    const acceso = await ejecutarConContexto({ tokenCAO: nuevoJwt(), usuario: {} }, () => tokenManager.obtenerAccessToken());
    await esperarTick();
    assert.equal(acceso, 'acc.tok.en');
    assert.equal(aviso.mock.calls.length, 1);
    assert.ok(!JSON.stringify(aviso.mock.calls[0].arguments).includes('REFRESH-FICTICIO'));
  });

  it('success=false → 503 sin accessToken', async () => {
    falsearFetch(() => envoltorio(null, { success: false, message: 'Sin aplicaciones', statusCode: 401 }));
    const err = await ejecutarConContexto({ tokenCAO: nuevoJwt(), usuario: {} }, () => tokenManager.obtenerAccessToken())
      .then(() => null, (e) => e);
    assert.equal(err.status, 503);
    assert.equal(err.cause.message, 'exchange con success=false');
  });

  it('olvidarSesion obliga a canjear de nuevo (logout de SIP)', async () => {
    const llamadas = falsearFetch(() => envoltorio({ accessToken: 'acc.tok.en' }));
    const token = nuevoJwt();
    const pedir = () => ejecutarConContexto({ tokenCAO: token, usuario: {} }, () => tokenManager.obtenerAccessToken());

    await pedir();
    await pedir();
    assert.equal(llamadas.filter((l) => l.url.endsWith('/Auth/exchange')).length, 1, 'la segunda usó la caché');

    tokenManager.olvidarSesion(token);
    await pedir();
    assert.equal(llamadas.filter((l) => l.url.endsWith('/Auth/exchange')).length, 2);
  });
});
