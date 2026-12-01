const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const { crearN8nVisionClient } = require('../../src/infrastructure/n8n/n8nVisionClient');

const URL_PRUEBA = 'https://n8n.test/webhook/x';
const CLAVE = 'clave-de-prueba';
const RESULTADO = { fixtureSummary: 'ok', rows: [], raw: 'descartar', otra: 1 };

const respuestaOk = (cuerpo = RESULTADO, headers = {}) => ({
  ok: true, status: 200,
  headers: { get: (n) => ({ 'content-type': 'application/json; charset=utf-8', ...headers })[n.toLowerCase()] ?? null },
  text: async () => (typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)),
});

function armar(fetchImpl, extra = {}) {
  const logs = [];
  const llamadas = [];
  const impl = async (...args) => { llamadas.push(args); return fetchImpl(...args); };
  const cliente = crearN8nVisionClient({
    url: URL_PRUEBA, apiKey: CLAVE, headerNombre: 'SIP', fetchImpl: impl, registrar: (m) => logs.push(m), ...extra,
  });
  return { cliente, logs, llamadas };
}

async function fallo(promesa) {
  try { await promesa; } catch (err) { return err; }
  assert.fail('debía rechazar');
}

describe('n8nVisionClient', () => {
  it('éxito: envía URL, header, redirect:error y señal; descarta raw y claves extra', async () => {
    const { cliente, llamadas } = armar(async () => respuestaOk());
    const salida = await cliente.analizar({ store: 'x' });
    const [url, init] = llamadas[0];
    assert.equal(url, URL_PRUEBA);
    assert.equal(init.headers.SIP, CLAVE);
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal);
    assert.deepEqual(salida, { fixtureSummary: 'ok', rows: [] });
  });

  it('n8n responde 401 → 503 sin details y log solo con el status', async () => {
    const { cliente, logs } = armar(async () => ({ ok: false, status: 401 }));
    const err = await fallo(cliente.analizar({}));
    assert.equal(err.status, 503);
    assert.equal(err.code, 'SERVICE_UNAVAILABLE');
    assert.equal(err.details, undefined);
    assert.deepEqual(logs, ['[n8nVision] n8n respondió 401']);
  });

  it('falla de red: 503 sin filtrar URL ni clave en error ni logs', async () => {
    const { cliente, logs } = armar(async () => {
      throw new TypeError(`fetch failed ${URL_PRUEBA} ${CLAVE}`, {
        cause: Object.assign(new Error('getaddrinfo ENOTFOUND n8n.test'), { code: 'ENOTFOUND' }),
      });
    });
    const err = await fallo(cliente.analizar({}));
    assert.equal(err.status, 503);
    assert.equal(err.cause, undefined);
    const visible = [err.message, JSON.stringify(err), ...logs].join(' ');
    assert.ok(!visible.includes('n8n.test') && !visible.includes(CLAVE));
    assert.deepEqual(logs, ['[n8nVision] falla de conexión: TypeError ENOTFOUND']);
  });

  it('timeout: 504 si la conexión o la lectura del cuerpo se agotan; TypeError → 503', async () => {
    const abortable = (init) => new Promise((_, rechazar) => init.signal.addEventListener('abort', () => rechazar(init.signal.reason)));
    const a = armar((_u, init) => abortable(init), { timeoutMs: 20 });
    assert.equal((await fallo(a.cliente.analizar({}))).status, 504);
    assert.equal((await fallo(a.cliente.analizar({}))).code, 'GATEWAY_TIMEOUT');

    const b = armar(async (_u, init) => ({ ...respuestaOk(), text: () => abortable(init) }), { timeoutMs: 20 });
    assert.equal((await fallo(b.cliente.analizar({}))).status, 504);

    const c = armar(async () => { throw new TypeError('x'); }, { timeoutMs: 20 });
    assert.equal((await fallo(c.cliente.analizar({}))).status, 503);
  });

  it('redirección (redirect: error) → 503', async () => {
    const { cliente } = armar(async () => { throw new TypeError('redirect mode is set to error'); });
    assert.equal((await fallo(cliente.analizar({}))).status, 503);
  });

  it('respuesta no JSON, enorme o con forma inválida → 503', async () => {
    const html = armar(async () => respuestaOk('<html>', { 'content-type': 'text/html' }));
    assert.equal((await fallo(html.cliente.analizar({}))).status, 503);

    const grande = armar(async () => respuestaOk(JSON.stringify({ fixtureSummary: 'x'.repeat(3 * 1024 * 1024), rows: [] })));
    assert.equal((await fallo(grande.cliente.analizar({}))).status, 503);

    const declarada = armar(async () => respuestaOk(RESULTADO, { 'content-length': String(3 * 1024 * 1024) }));
    assert.equal((await fallo(declarada.cliente.analizar({}))).status, 503);

    const forma = armar(async () => respuestaOk({ fixtureSummary: '', rows: 'x' }));
    assert.equal((await fallo(forma.cliente.analizar({}))).status, 503);

    const noJson = armar(async () => respuestaOk('no es json'));
    assert.equal((await fallo(noJson.cliente.analizar({}))).status, 503);
  });

  it('configuración ausente o inválida → 503 sin llamar a n8n', async () => {
    const casos = [
      { url: '' }, { apiKey: undefined }, { headerNombre: '' },
      { url: 'http://n8n.test/x' }, { headerNombre: 'SIP X' }, { apiKey: 'a\nb' },
    ];
    for (const caso of casos) {
      const { cliente, llamadas } = armar(async () => respuestaOk(), caso);
      assert.equal((await fallo(cliente.analizar({}))).status, 503, JSON.stringify(Object.keys(caso)));
      assert.equal(llamadas.length, 0);
    }
  });
});
