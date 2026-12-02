// C-20: modo degradado → 503 genérico antes de parsers y router, en el mismo orden que app.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { crearServicioNoDisponible } = require('../../src/infrastructure/http/middlewares/servicioNoDisponible');

async function conServidor(variablesInvalidas, fn) {
  const contador = { router: 0 };
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: 'http://localhost:5173' }));
  app.use('/api/v1', crearServicioNoDisponible(variablesInvalidas));
  app.use('/api/v1/agente-extractor/pdf-planograma', express.json({ limit: '21mb' }));
  app.use(express.json({ limit: '8mb' }));
  app.use('/api/v1', (req, res) => { contador.router++; res.json({ ok: true }); });
  const servidor = http.createServer(app);
  await new Promise((r) => servidor.listen(0, r));
  const base = `http://127.0.0.1:${servidor.address().port}/api/v1`;
  try { await fn(base, contador); } finally {
    servidor.closeAllConnections?.();
    await new Promise((r) => servidor.close(r));
  }
}

test('modo degradado: health, ruta sin token y POST grande responden 503 exacto sin tocar el router', async () => {
  await conServidor(['FILTRO_TIENDA'], async (base, contador) => {
    const esperado = { error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible. Intenta más tarde.' } };
    const peticiones = [
      fetch(`${base}/health`),
      fetch(`${base}/tiendas`),
      fetch(`${base}/agente-extractor/pdf-planograma`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pdf: 'a'.repeat(1024 * 1024) }),
      }),
    ];
    for (const p of peticiones) {
      const res = await p;
      assert.equal(res.status, 503);
      const texto = await res.text();
      assert.deepEqual(JSON.parse(texto), esperado);
      assert.ok(!/FILTRO|TIENDA|observar/.test(texto));
    }
    assert.equal(contador.router, 0);
  });
});

test('sin variables inválidas la petición llega al siguiente middleware', async () => {
  await conServidor([], async (base, contador) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    assert.equal(contador.router, 1);
  });
});
