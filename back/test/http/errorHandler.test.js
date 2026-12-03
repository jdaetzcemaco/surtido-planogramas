// H4 (T1): el errorHandler nunca devuelve `details` en un 5xx, solo expone el mensaje de los códigos
// 5xx públicos, conserva `details` en los 4xx y nunca lanza.
process.env.NODE_ENV = 'development'; // DEV en Azure: antes devolvía el mensaje interno en `details` (A-12)
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';

const { describe, it, before, after, mock } = require('node:test');
const assert  = require('node:assert/strict');
const util    = require('node:util');
const express = require('express');
const Joi     = require('joi');

const errorHandler = require('../../src/infrastructure/http/middlewares/errorHandler');
const { errorExportacionDemasiadoGrande } = require('../../src/domain/compartido/erroresExportacion');

const casos = new Map();
function crearApp() {
  const app = express();
  app.get('/ruta', (req, res, next) => next(casos.get(req.query.caso)()));
  app.get('/escribe', (req, res, next) => { res.write('x'); next(new Error('tarde')); });
  app.use(errorHandler);
  return app;
}

describe('errorHandler (H4)', () => {
  const servidor = crearApp().listen(0);
  const base = () => `http://127.0.0.1:${servidor.address().port}`;
  const pedir = async (caso, factory, extra = '', headers = {}) => {
    casos.set(caso, factory);
    const res = await fetch(`${base()}/ruta?caso=${caso}${extra}`, { headers });
    return { res, cuerpo: await res.json() };
  };
  let silencio;
  before(() => { silencio = mock.method(console, 'error', () => {}); });
  after(() => { servidor.close(); mock.restoreAll(); });

  it('A-11 (a) 503 con details: conserva status/code/message y descarta details', async () => {
    const { res, cuerpo } = await pedir('a', () => Object.assign(new Error('m'), { status: 503, code: 'SERVICE_UNAVAILABLE', details: 'x' }));
    assert.equal(res.status, 503);
    assert.deepEqual(cuerpo, { error: { code: 'SERVICE_UNAVAILABLE', message: 'm' } });
    assert.deepEqual(Object.keys(cuerpo.error), ['code', 'message']);
  });

  it('A-11 (b) 500 con details: genérico y sin details', async () => {
    const { res, cuerpo } = await pedir('b', () => Object.assign(new Error('interno'), { status: 500, details: 'x' }));
    assert.equal(res.status, 500);
    assert.deepEqual(cuerpo, { error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } });
  });

  it('A-11 (c) 400 con details (validacion.js) los conserva', async () => {
    const { res, cuerpo } = await pedir('c', () => Object.assign(new Error('Datos inválidos'), { status: 400, code: 'VALIDATION_ERROR', details: ['a'] }));
    assert.equal(res.status, 400);
    assert.deepEqual(cuerpo.error.details, ['a']);
  });

  it('A-11 (d) 422 de exportación conserva { filas, maximo }', async () => {
    const { res, cuerpo } = await pedir('d', () => errorExportacionDemasiadoGrande(5000, 1000));
    assert.equal(res.status, 422);
    assert.equal(cuerpo.error.code, 'EXPORTACION_DEMASIADO_GRANDE');
    assert.deepEqual(cuerpo.error.details, { filas: 5000, maximo: 1000 });
  });

  it('A-11 (e) error de Joi → 400 con details arreglo', async () => {
    const { res, cuerpo } = await pedir('e', () => Joi.object({ a: Joi.number() }).validate({ a: 'x' }).error);
    assert.equal(res.status, 400);
    assert.equal(cuerpo.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(cuerpo.error.details) && cuerpo.error.details.length === 1);
  });

  it('4xx por STATUS_MAP sin status explícito conserva details', async () => {
    const { res, cuerpo } = await pedir('map', () => Object.assign(new Error('no'), { code: 'CONFLICT', details: { x: 1 } }));
    assert.equal(res.status, 409);
    assert.deepEqual(cuerpo.error.details, { x: 1 });
  });

  it('A-12 NODE_ENV=development: un error interno no filtra su mensaje', async () => {
    const { res, cuerpo } = await pedir('sql', () => new Error('SELECT * FROM Planograma WHERE id = 1'));
    assert.equal(res.status, 500);
    assert.deepEqual(cuerpo, { error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } });
    assert.ok(!JSON.stringify(cuerpo).includes('SELECT'));
  });

  it('A-13 status no numérico o 3xx → 500 JSON sin lanzar', async () => {
    for (const status of ['ECONNRESET', 302]) {
      const { res, cuerpo } = await pedir(`s${status}`, () => Object.assign(new Error('x'), { status }));
      assert.equal(res.status, 500);
      assert.match(res.headers.get('content-type'), /application\/json/);
      assert.equal(cuerpo.error.code, 'INTERNAL_ERROR');
    }
  });

  it('err que no es un objeto (string o null) → 500 sin lanzar', () => {
    for (const valor of ['texto', null]) {
      let status; let cuerpo;
      const res = { headersSent: false, status(s) { status = s; return this; }, json(c) { cuerpo = c; } };
      errorHandler(valor, { method: 'GET', baseUrl: '', path: '/' }, res, () => {});
      assert.equal(status, 500);
      assert.equal(cuerpo.error.code, 'INTERNAL_ERROR');
    }
  });

  it('A-14 con headersSent delega en next(err) sin escribir', async () => {
    const llamadas = [];
    const err = new Error('x');
    const res = { headersSent: true, status() { throw new Error('no debe escribir'); } };
    errorHandler(err, { method: 'GET', baseUrl: '', path: '/' }, res, (e) => llamadas.push(e));
    assert.deepEqual(llamadas, [err]);

    // Por HTTP: la respuesta termina y no aparece ERR_HTTP_HEADERS_SENT en el log.
    silencio.mock.resetCalls();
    await fetch(`${base()}/escribe`).then((r) => r.text()).catch(() => {});
    assert.ok(!util.inspect(silencio.mock.calls.map((c) => c.arguments)).includes('ERR_HTTP_HEADERS_SENT'));
  });

  it('A-15 5xx con código ajeno (OpenAI server_error) → 500 genérico', async () => {
    const { res, cuerpo } = await pedir('oa', () => Object.assign(new Error('upstream openai detalle interno'), { status: 502, code: 'server_error' }));
    assert.equal(res.status, 500);
    assert.equal(cuerpo.error.code, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(cuerpo).includes('detalle interno'));
  });

  it('504 GATEWAY_TIMEOUT y EXPORTACION_EN_CURSO conservan status y mensaje propios', async () => {
    const a = await pedir('gt', () => Object.assign(new Error('Tardó demasiado'), { status: 504, code: 'GATEWAY_TIMEOUT' }));
    assert.equal(a.res.status, 504);
    assert.deepEqual(a.cuerpo, { error: { code: 'GATEWAY_TIMEOUT', message: 'Tardó demasiado' } });
    const b = await pedir('ec', () => Object.assign(new Error('En curso'), { status: 503, code: 'EXPORTACION_EN_CURSO' }));
    assert.equal(b.res.status, 503);
    assert.equal(b.cuerpo.error.message, 'En curso');
  });

  it('A-16 (handler) el log de un 5xx lleva la ruta sin query y no el token ni el header', async () => {
    silencio.mock.resetCalls();
    await pedir('log', () => Object.assign(new Error('caída'), { status: 503, code: 'SERVICE_UNAVAILABLE' }),
      '&token=jwt-prueba-secreto', { Authorization: 'Bearer jwt-prueba-secreto' });
    const salida = util.inspect(silencio.mock.calls.map((c) => c.arguments), { depth: 6 });
    assert.match(salida, /\/ruta/);
    assert.ok(!salida.includes('jwt-prueba-secreto'));
    assert.ok(!salida.includes('Bearer '));
  });

  it('un 5xx se registra con su cause (ECONNREFUSED) y el método', async () => {
    silencio.mock.resetCalls();
    await pedir('cause', () => Object.assign(
      new Error('pub', { cause: new Error('connect ECONNREFUSED 10.20.12.9:443') }),
      { status: 503, code: 'SERVICE_UNAVAILABLE' },
    ));
    const salida = util.inspect(silencio.mock.calls.map((c) => c.arguments), { depth: 6 });
    assert.match(salida, /ECONNREFUSED/);
    assert.match(salida, /metodo: 'GET'/);
  });
});
