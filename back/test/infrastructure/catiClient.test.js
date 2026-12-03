// H4/H5 (T4, T5): exchange y llamadas a CATI con timeout, mensajes fijos y causa solo en el log.
process.env.NODE_ENV = 'test';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.CATI_BASE_URL = 'http://cati.test';
process.env.CATI_API_KEY = 'CLAVE-PRUEBA-XYZ';

const { describe, it, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const util   = require('node:util');

const catiClient    = require('../../src/infrastructure/cati/catiClient');
const tokenManager  = require('../../src/infrastructure/cati/tokenManager');
const errorHandler  = require('../../src/infrastructure/http/middlewares/errorHandler');
const { ejecutarConContexto } = require('../../src/infrastructure/http/contextoSolicitud');

const MENSAJE = 'CATI no está disponible en este momento';
let contador = 0;
const nuevoJwt = () => { contador += 1; return `jwt-prueba-secreto.${contador}.firma`; };
const conSesion = (fn, token = nuevoJwt()) => ejecutarConContexto({ tokenCAO: token, usuario: {} }, fn);

const exchangeOk = { ok: true, status: 200, json: async () => ({ accessToken: 'x.y.z' }) };

// Pasa el error por el errorHandler real y devuelve { status, cuerpo }.
function respuestaDe(err) {
  const r = { headersSent: false, status(s) { this.codigo = s; return this; }, json(c) { this.cuerpo = c; } };
  errorHandler(err, { method: 'GET', baseUrl: '/api/v1', path: '/jerarquia/areas' }, r, () => {});
  return { status: r.codigo, cuerpo: r.cuerpo };
}

// Mock de AbortSignal.timeout: registra los ms y entrega una señal por llamada que se vence a mano.
function controlarTimeout() {
  const registro = [];
  const controles = [];
  mock.method(AbortSignal, 'timeout', (ms) => {
    const ctl = new AbortController();
    registro.push(ms);
    controles.push(ctl);
    return ctl.signal;
  });
  return { registro, vencer: () => controles.forEach((c) => c.abort(new DOMException('vencido', 'TimeoutError'))) };
}

// fetch falso: `respuestas(url, init)` decide por URL; devuelve las URLs llamadas.
function falsearFetch(respuestas) {
  const urls = [];
  mock.method(globalThis, 'fetch', async (url, init) => {
    urls.push(String(url));
    return respuestas(String(url), init);
  });
  return urls;
}
const esExchange = (url) => url.endsWith('/Auth/exchange');
const colgar = (init) => new Promise((_, rej) => {
  if (init.signal.aborted) rej(init.signal.reason); else init.signal.addEventListener('abort', () => rej(init.signal.reason));
});
const tick = () => new Promise((r) => setImmediate(r));
const capturar = (p) => p.then(() => null, (e) => e);

describe('CATI: exchange de token (T4)', () => {
  afterEach(() => mock.restoreAll());

  it('A-05 el exchange cae en red → 503 sin details ni host; la causa queda en err.cause', async () => {
    mock.method(console, 'error', () => {});
    const causaRed = new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 10.20.12.9:443') });
    falsearFetch(() => { throw causaRed; });

    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.status, 503);
    assert.equal(err.cause, causaRed);
    const { status, cuerpo } = respuestaDe(err);
    assert.equal(status, 503);
    assert.deepEqual(cuerpo, { error: { code: 'SERVICE_UNAVAILABLE', message: MENSAJE } });
    assert.ok(!JSON.stringify(cuerpo).includes('10.20.12.9'));
  });

  it('A-07 (exchange) 401 y 403 de CATI → 503, nunca 401', async () => {
    for (const status of [401, 403]) {
      falsearFetch(() => ({ ok: false, status }));
      const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
      assert.equal(err.status, 503, `status ${status}`);
      assert.equal(err.message, MENSAJE);
      assert.ok(!err.message.includes(String(status)));
      mock.restoreAll();
    }
  });

  it('C-04 b: un cuerpo ilegible del exchange no deja el fragmento del accessToken en la causa', async () => {
    falsearFetch(() => ({
      ok: true, status: 200,
      json: async () => { throw new SyntaxError('Unexpected token e in JSON at position 0 "eyJhbGciOi..."'); },
    }));
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.status, 503);
    assert.ok(!util.inspect(err).includes('eyJhbGciOi'));
    assert.match(err.cause.message, /cuerpo ilegible \(SyntaxError\)/);
  });

  it('exchange sin accessToken → 503 con causa propia', async () => {
    falsearFetch(() => ({ ok: true, status: 200, json: async () => ({}) }));
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.status, 503);
    assert.equal(err.cause.message, 'exchange sin accessToken');
  });

  it('A-19 (exchange) el timeout del exchange es 5000', async () => {
    const { registro } = controlarTimeout();
    const urls = falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: true, status: 200, json: async () => [] }));
    await conSesion(() => catiClient.get('/Jerarquia/Area'));
    assert.ok(urls[0].endsWith('/Auth/exchange'));
    assert.equal(registro[0], 5000);
    assert.equal(tokenManager.TIMEOUT_EXCHANGE_MS, 5000);
  });

  it('A-20 (exchange) exchange colgado: al vencer la señal → 503', async () => {
    const { vencer } = controlarTimeout();
    falsearFetch((url, init) => colgar(init));
    const promesa = conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    await tick();
    vencer();
    const err = await promesa;
    assert.equal(err.status, 503);
    assert.equal(err.cause.name, 'TimeoutError');
  });
});

describe('CATI: solicitar y stock en lote (T5)', () => {
  afterEach(() => mock.restoreAll());

  it('A-06 CATI responde 500 → mensaje fijo; el cuerpo no trae ruta, status ni catiStatus', async () => {
    const aviso = mock.method(console, 'error', () => {});
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: false, status: 500 }));
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.catiStatus, 500); // propiedad interna
    assert.equal(err.details, undefined);

    const { status, cuerpo } = respuestaDe(err);
    assert.equal(status, 503);
    assert.deepEqual(Object.keys(cuerpo.error), ['code', 'message']);
    assert.equal(cuerpo.error.message, MENSAJE);
    const texto = JSON.stringify(cuerpo);
    for (const prohibido of ['/Jerarquia', '500', 'catiStatus']) assert.ok(!texto.includes(prohibido), prohibido);

    // A-16: el log lleva la causa y no los secretos.
    const salida = util.inspect(aviso.mock.calls.map((c) => c.arguments), { depth: 8 });
    assert.match(salida, /CATI status 500 en \/Jerarquia\/Area/);
    for (const secreto of ['CLAVE-PRUEBA-XYZ', 'jwt-prueba-secreto', 'Bearer ']) assert.ok(!salida.includes(secreto), secreto);
  });

  it('A-16 (A-05) el log de una caída de red lleva ECONNREFUSED y la ruta, sin secretos', async () => {
    const aviso = mock.method(console, 'error', () => {});
    falsearFetch((url) => {
      if (esExchange(url)) return exchangeOk;
      throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 10.20.12.9:443') });
    });
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area', { x: '1' })));
    respuestaDe(err);
    const salida = util.inspect(aviso.mock.calls.map((c) => c.arguments), { depth: 8 });
    assert.match(salida, /ECONNREFUSED/);
    assert.match(salida, /\/api\/v1\/jerarquia\/areas/);
    for (const secreto of ['CLAVE-PRUEBA-XYZ', 'jwt-prueba-secreto', 'Bearer ']) assert.ok(!salida.includes(secreto), secreto);
  });

  it('A-07 (solicitar) 401 y 403 de CATI → 503', async () => {
    for (const status of [401, 403]) {
      falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: false, status }));
      const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
      assert.equal(err.status, 503, `status ${status}`);
      mock.restoreAll();
    }
  });

  it('un cuerpo ilegible de solicitar → 503 con mensaje fijo y causa sin el SyntaxError', async () => {
    falsearFetch((url) => (esExchange(url) ? exchangeOk : {
      ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); },
    }));
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.status, 503);
    assert.equal(err.message, MENSAJE);
    assert.ok(!util.inspect(err).includes('Unexpected token'));
  });

  it('A-08 stock en lote con cuerpo ilegible → 503 fijo y el SKU no queda en vuelo', async () => {
    mock.method(console, 'warn', () => {});
    mock.method(console, 'error', () => {});
    falsearFetch((url) => (esExchange(url) ? exchangeOk : {
      ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token < in JSON'); },
    }));
    const err = await conSesion(() => capturar(catiClient.obtenerStockSapBulk(['SKU-A'])));
    assert.equal(err.status, 503);
    assert.equal(err.message, MENSAJE);
    const { cuerpo } = respuestaDe(err);
    const texto = JSON.stringify(cuerpo);
    assert.ok(!texto.includes('Unexpected token') && !texto.includes('is not valid JSON'));

    // Una segunda llamada inmediata no queda colgada (stockEnCurso se liberó).
    const segunda = await Promise.race([
      conSesion(() => capturar(catiClient.obtenerStockSapBulk(['SKU-A']))),
      new Promise((r) => setTimeout(() => r('colgada'), 1000)),
    ]);
    assert.notEqual(segunda, 'colgada');
    assert.equal(segunda.status, 503);
  });

  it('A-19 sin timeoutMs → 10000; con timeoutMs → el indicado', async () => {
    const { registro } = controlarTimeout();
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: true, status: 200, json: async () => [] }));
    await conSesion(() => catiClient.get('/Jerarquia/Area'));
    await conSesion(() => catiClient.get('/Jerarquia/Area', {}, { timeoutMs: 5000 }));
    // por llamada: exchange (5000) + solicitar
    assert.deepEqual(registro, [5000, 10000, 5000, 5000]);
    assert.equal(catiClient.TIMEOUT_CATI_POR_DEFECTO_MS, 10000);
  });

  it('A-20 sin timeoutMs y CATI colgado: al vencer la señal → 503 con mensaje fijo', async () => {
    const { vencer } = controlarTimeout();
    falsearFetch((url, init) => (esExchange(url) ? exchangeOk : colgar(init)));
    const promesa = conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    await tick(); await tick();
    vencer();
    const err = await promesa;
    assert.equal(err.status, 503);
    assert.equal(err.message, MENSAJE);
    assert.equal(err.cause.name, 'TimeoutError');
  });

  it('regresión: 404 → null; obtenerProducto con 400 de CATI → null', async () => {
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: false, status: 404 }));
    assert.equal(await conSesion(() => catiClient.get('/Jerarquia/Area')), null);
    mock.restoreAll();

    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: false, status: 400 }));
    assert.equal(await conSesion(() => catiClient.obtenerProducto('SKU-X')), null);
  });
});

describe('CATI: ronda 1 de revisión', () => {
  afterEach(() => mock.restoreAll());

  it('el warn del stock en lote lleva el error completo con su causa y sin secretos', async () => {
    const warn = mock.method(console, 'warn', () => {});
    mock.method(console, 'error', () => {});
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: false, status: 500 }));
    await conSesion(() => capturar(catiClient.obtenerStockSapBulk(['SKU-R1'])));
    const salida = util.inspect(warn.mock.calls.map((c) => c.arguments), { depth: 8 });
    assert.match(salida, /CATI status 500/);
    for (const secreto of ['CLAVE-PRUEBA-XYZ', 'jwt-prueba-secreto', 'Bearer ', 'Authorization']) {
      assert.ok(!salida.includes(secreto), secreto);
    }
  });

  it('M-2 timeoutMs no válido (0, negativo, NaN, decimal, texto) usa 10000 y nunca lanza fuera del try', async () => {
    const { registro } = controlarTimeout();
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: true, status: 200, json: async () => [] }));
    for (const invalido of [0, -5, NaN, Infinity, 1.5, '5000']) {
      registro.length = 0;
      await conSesion(() => catiClient.get('/Jerarquia/Area', {}, { timeoutMs: invalido }));
      assert.equal(registro[registro.length - 1], 10000, String(invalido));
    }
  });

  it('M-2 si AbortSignal.timeout lanza, la respuesta es 503 y no un error crudo', async () => {
    falsearFetch((url) => (esExchange(url) ? exchangeOk : { ok: true, status: 200, json: async () => [] }));
    const original = AbortSignal.timeout;
    let llamadas = 0;
    mock.method(AbortSignal, 'timeout', (ms) => {
      llamadas += 1;
      if (llamadas === 2) throw new RangeError('valor fuera de rango');
      return original.call(AbortSignal, ms);
    });
    const err = await conSesion(() => capturar(catiClient.get('/Jerarquia/Area')));
    assert.equal(err.status, 503);
    assert.equal(err.message, MENSAJE);
  });
});
