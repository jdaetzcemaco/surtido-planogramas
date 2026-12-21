// POST /agente-extractor/vision: limitadores por usuario y orden validación → limitador de visión,
// contra el router real con el cliente n8n falso (nunca se llama a n8n). Desde H3b la ruta responde
// 202 con un trabajo asíncrono que se consulta en GET /agente-extractor/trabajos/:id.
const { describe, it, after } = require('node:test');
const assert                  = require('node:assert/strict');
const express                 = require('express');
const path                    = require('node:path');

process.env.NODE_ENV = 'test'; // obligatoria y exacta: sin ella env.js queda en modo degradado (SIP-13)

const SRC = path.join(__dirname, '../../src');
let llamadas = 0;
const rutaCliente = require.resolve(path.join(SRC, 'infrastructure/n8n/n8nVisionClient.js'));
require.cache[rutaCliente] = {
  id: rutaCliente, filename: rutaCliente, loaded: true, children: [], paths: [],
  exports: {
    analizar: async (datos) => {
      llamadas += 1;
      if (datos.store === 'FALLA') throw Object.assign(new Error('n8n caído'), { status: 503, code: 'SERVICE_UNAVAILABLE' });
      return { fixtureSummary: '', rows: [] };
    },
  },
};

const errorHandler = require('../../src/infrastructure/http/middlewares/errorHandler');
const router = require('../../src/infrastructure/http/routes/agenteExtractor.routes');

const PERMISOS = Array.from({ length: 10 }, (_, i) => `PLA${String(i + 1).padStart(3, '0')}`);
const VALIDO = { store: 'T1', fixture: { name: 'G' }, photos: [{ id: 'a', label: '', dataUrl: 'data:image/jpeg;base64,AAAA' }], catalog: [] };

describe('POST /agente-extractor/vision', () => {
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  app.use((req, _res, next) => {
    const numero = req.get('x-empleado');
    req.usuario = { numeroEmpleado: numero, usuario: numero, permisos: PERMISOS, tiendas: [] };
    next();
  });
  app.use('/agente-extractor', router);
  app.use(errorHandler);

  const servidor = app.listen(0);
  after(() => servidor.close());
  const base = () => `http://127.0.0.1:${servidor.address().port}/agente-extractor`;
  const enviar = (empleado, cuerpo) => fetch(`${base()}/vision`, {
    method: 'POST', headers: { 'x-empleado': empleado, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });
  const consultar = (empleado, id) => fetch(`${base()}/trabajos/${id}`, { headers: { 'x-empleado': empleado } });

  it('la 11.ª válida del mismo usuario → 429 y el cliente se invoca 10 veces; otro usuario → 200', async () => {
    llamadas = 0;
    for (let i = 0; i < 10; i += 1) assert.equal((await enviar('V1', VALIDO)).status, 202);
    const once = await enviar('V1', VALIDO);
    assert.equal(once.status, 429);
    assert.equal((await once.json()).error.code, 'RATE_LIMITED');
    assert.equal(llamadas, 10);
    assert.equal((await enviar('V2', VALIDO)).status, 202);
  });

  it('los cuerpos inválidos no gastan el cupo de visión', async () => {
    for (let i = 0; i < 15; i += 1) {
      const res = await enviar('V3', { ...VALIDO, photos: [] });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'VALIDATION_ERROR');
    }
    assert.equal((await enviar('V3', VALIDO)).status, 202);
  });

  it('el limitador general (30/min) sí cuenta los cuerpos inválidos', async () => {
    for (let i = 0; i < 30; i += 1) assert.equal((await enviar('V4', { ...VALIDO, photos: [] })).status, 400);
    assert.equal((await enviar('V4', VALIDO)).status, 429);
  });

  it('clave desconocida en la raíz → 400', async () => {
    assert.equal((await enviar('V5', { ...VALIDO, extra: 1 })).status, 400);
  });

  it('H3b: 202 con trabajoId; la consulta devuelve el resultado solo a su dueño', async () => {
    const res = await enviar('V6', VALIDO);
    assert.equal(res.status, 202);
    const { trabajoId, estado } = await res.json();
    assert.equal(estado, 'en_curso');
    await new Promise((r) => setImmediate(r));
    const propio = await consultar('V6', trabajoId);
    assert.equal(propio.status, 200);
    assert.deepEqual(await propio.json(), { estado: 'listo', resultado: { fixtureSummary: '', rows: [] } });
    assert.equal((await consultar('OTRO', trabajoId)).status, 404);
    assert.equal((await consultar('V6', 'no-existe')).status, 404);
  });

  it('H3b: un error del servicio queda en el trabajo con la forma pública del error', async () => {
    const res = await enviar('V7', { ...VALIDO, store: 'FALLA' });
    const { trabajoId } = await res.json();
    await new Promise((r) => setImmediate(r));
    const cuerpo = await (await consultar('V7', trabajoId)).json();
    assert.equal(cuerpo.estado, 'error');
    assert.equal(cuerpo.status, 503);
    assert.equal(cuerpo.error.code, 'SERVICE_UNAVAILABLE');
  });

  it('H3b: las consultas no gastan el cupo general del extractor', async () => {
    const { trabajoId } = await (await enviar('V8', VALIDO)).json();
    for (let i = 0; i < 40; i += 1) assert.equal((await consultar('V8', trabajoId)).status, 200);
    assert.equal((await enviar('V8', VALIDO)).status, 202);
  });
});
