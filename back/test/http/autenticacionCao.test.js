// H5 (T3): por HTTP, CAO colgado o con cuerpo no JSON deja la petición en 503 sin autenticar.
process.env.NODE_ENV = 'test';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';

const { describe, it, afterEach, after, mock } = require('node:test');
const assert  = require('node:assert/strict');
const util    = require('node:util');
const express = require('express');

const autenticacion = require('../../src/infrastructure/http/middlewares/autenticacion');
const errorHandler  = require('../../src/infrastructure/http/middlewares/errorHandler');

const MENSAJE_CAO = 'No se pudo validar la sesión: CAO no está disponible';
const fetchReal = globalThis.fetch; // las peticiones a la app usan el fetch real; CAO usa el falso
const jwt = (payload, firma) => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${firma}`;
let ejecuciones = 0;

function crearApp() {
  const app = express();
  app.get('/sesion', autenticacion, (req, res) => { ejecuciones += 1; res.json(req.usuario); });
  app.use(errorHandler);
  return app;
}

describe('autenticacion con CAO caído (H5)', () => {
  const servidor = crearApp().listen(0);
  const base = () => `http://127.0.0.1:${servidor.address().port}`;
  const pedir = (token) => fetchReal(`${base()}/sesion`, { headers: { Authorization: `Bearer ${token}` } });
  afterEach(() => mock.restoreAll());
  after(() => servidor.close());

  it('A-01 CAO colgado: 503 fijo, el handler no corre y no queda en caché', async () => {
    mock.method(console, 'error', () => {});
    mock.method(console, 'warn', () => {});
    const ctl = new AbortController();
    const ms = [];
    mock.method(AbortSignal, 'timeout', (v) => { ms.push(v); return ctl.signal; });
    const llamadas = [];
    mock.method(globalThis, 'fetch', (url, init) => {
      llamadas.push(url);
      return new Promise((_, rej) => {
        if (init.signal.aborted) rej(init.signal.reason); else init.signal.addEventListener('abort', () => rej(init.signal.reason));
      });
    });
    const token = jwt({ user: '999999' }, 'h01');

    const respuesta = pedir(token);
    await new Promise((r) => setTimeout(r, 50));
    ctl.abort(new DOMException('vencido', 'TimeoutError'));
    const res = await respuesta;
    const cuerpo = await res.json();

    assert.equal(res.status, 503);
    assert.deepEqual(cuerpo, { error: { code: 'SERVICE_UNAVAILABLE', message: MENSAJE_CAO } });
    assert.equal(ejecuciones, 0);
    assert.ok(!JSON.stringify(cuerpo).includes('999999'));
    assert.deepEqual(ms, [5000]);

    // Segunda petición con el mismo token: vuelve a consultar a CAO (no quedó en caché).
    const antes = llamadas.length;
    const otra = await pedir(token);
    assert.equal(otra.status, 503);
    assert.ok(llamadas.length > antes);
  });

  it('A-03 CAO responde 200 con HTML: 503, sin identidad del JWT', async () => {
    mock.method(console, 'error', () => {});
    mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, text: async () => '<html>Mantenimiento</html>' }));
    const res = await pedir(jwt({ user: '999999' }, 'h03'));
    const cuerpo = await res.json();
    assert.equal(res.status, 503);
    assert.equal(cuerpo.error.message, MENSAJE_CAO);
    assert.equal(ejecuciones, 0);
    assert.ok(!JSON.stringify(cuerpo).includes('999999'));
  });

  it('A-16 (CAO) los logs de un 503 no contienen el JWT ni "Bearer "', async () => {
    const espiaError = mock.method(console, 'error', () => {});
    const espiaWarn = mock.method(console, 'warn', () => {});
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 10.20.12.9:443') });
    });
    const res = await pedir('jwt-prueba-secreto.cuerpo.firma');
    assert.equal(res.status, 503);
    const salida = util.inspect([...espiaError.mock.calls, ...espiaWarn.mock.calls].map((c) => c.arguments), { depth: 8 });
    assert.match(salida, /ECONNREFUSED/);
    assert.ok(!salida.includes('jwt-prueba-secreto'));
    assert.ok(!salida.includes('Bearer '));
  });
});
