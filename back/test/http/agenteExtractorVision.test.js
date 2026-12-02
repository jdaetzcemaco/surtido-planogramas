// POST /agente-extractor/vision: limitadores por usuario y orden validación → limitador de visión,
// contra el router real con el cliente n8n falso (nunca se llama a n8n).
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
  exports: { analizar: async () => { llamadas += 1; return { fixtureSummary: '', rows: [] }; } },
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
  const enviar = (empleado, cuerpo) => fetch(`http://127.0.0.1:${servidor.address().port}/agente-extractor/vision`, {
    method: 'POST', headers: { 'x-empleado': empleado, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
  });

  it('la 11.ª válida del mismo usuario → 429 y el cliente se invoca 10 veces; otro usuario → 200', async () => {
    llamadas = 0;
    for (let i = 0; i < 10; i += 1) assert.equal((await enviar('V1', VALIDO)).status, 200);
    const once = await enviar('V1', VALIDO);
    assert.equal(once.status, 429);
    assert.equal((await once.json()).error.code, 'RATE_LIMITED');
    assert.equal(llamadas, 10);
    assert.equal((await enviar('V2', VALIDO)).status, 200);
  });

  it('los cuerpos inválidos no gastan el cupo de visión', async () => {
    for (let i = 0; i < 15; i += 1) {
      const res = await enviar('V3', { ...VALIDO, photos: [] });
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'VALIDATION_ERROR');
    }
    assert.equal((await enviar('V3', VALIDO)).status, 200);
  });

  it('el limitador general (30/min) sí cuenta los cuerpos inválidos', async () => {
    for (let i = 0; i < 30; i += 1) assert.equal((await enviar('V4', { ...VALIDO, photos: [] })).status, 400);
    assert.equal((await enviar('V4', VALIDO)).status, 429);
  });

  it('clave desconocida en la raíz → 400', async () => {
    assert.equal((await enviar('V5', { ...VALIDO, extra: 1 })).status, 400);
  });
});
