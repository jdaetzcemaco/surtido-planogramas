// H7 (T6, A-18): la app confía en un solo proxy (número 1, nunca `true`) y un X-Forwarded-For con
// `ip:puerto` (formato de App Service) no rompe nada.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.NODE_ENV = 'test';
process.env.FILTRO_TIENDA = 'bloquear'; // obligatoria: sin ella toda la API respondería 503

const SRC = path.join(__dirname, '../../src');

function reemplazarModulo(relativo, exports) {
  const ruta = require.resolve(path.join(SRC, relativo));
  require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports, children: [], paths: [] };
}
function fallaSiSeUsa() { throw new Error('infraestructura no disponible en prueba'); }
const stubInfra = new Proxy(function stub() {}, { get: () => fallaSiSeUsa, apply: fallaSiSeUsa });

reemplazarModulo('infrastructure/db/connection.js', stubInfra);
reemplazarModulo('infrastructure/cati/catiClient.js', stubInfra);
reemplazarModulo('infrastructure/n8n/n8nVisionClient.js', stubInfra);

const app = require('../../src/infrastructure/http/app');

let servidor; let base;
test.before(async () => {
  servidor = http.createServer(app);
  await new Promise((resolve) => servidor.listen(0, resolve));
  base = `http://127.0.0.1:${servidor.address().port}/api/v1`;
});
test.after(async () => {
  servidor.closeAllConnections?.();
  await new Promise((resolve) => servidor.close(resolve));
});

test('A-18 trust proxy es exactamente el número 1 (no true)', () => {
  assert.strictEqual(app.get('trust proxy'), 1);
});

test('A-18 X-Forwarded-For con ip:puerto → /health responde 200 sin errores', async (t) => {
  const errores = t.mock.method(console, 'error', () => {});
  const res = await fetch(`${base}/health`, { headers: { 'X-Forwarded-For': '1.2.3.4:5678, 5.6.7.8' } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
  assert.equal(errores.mock.calls.length, 0);
});
