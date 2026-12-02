// SIP-13 (C1, A6): con NODE_ENV=production y PRUEBAS_HABILITADAS=true, /pruebas no existe y el encabezado se ignora.
// CAO/BD/CATI/Blob falsos: cualquier acceso a BD cuenta y falla.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

process.env.NODE_ENV = 'production';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.FILTRO_TIENDA = 'bloquear';
process.env.PRUEBAS_HABILITADAS = 'true';

const SRC = path.join(__dirname, '../../src');
const accesos = { bd: 0, cati: 0, blob: 0 };
let contando = false;

function crearStub(clave) {
  const falla = () => {
    if (contando) accesos[clave]++;
    throw new Error(`${clave} no disponible en prueba`);
  };
  const stub = new Proxy(function stubInfra() {}, {
    get: (_t, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : (contando ? falla() : stub)),
    apply: () => falla(),
  });
  return stub;
}

function reemplazarModulo(relativo, exports) {
  const ruta = require.resolve(path.join(SRC, relativo));
  require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports, children: [], paths: [] };
}

const rango = (desde, hasta) => Array.from({ length: hasta - desde + 1 }, (_, i) => `PLA${String(desde + i).padStart(3, '0')}`);
const usuario = (numeroEmpleado, permisos) => Object.freeze({
  id: numeroEmpleado, numeroEmpleado, usuario: numeroEmpleado, nombre: 'Prueba',
  perfiles: Object.freeze([]), permisos: Object.freeze(permisos), tiendas: Object.freeze([]),
});
const USUARIOS = Object.freeze({
  analista: usuario('1', rango(1, 10)),
  tienda:   usuario('2', ['PLA009', 'PLA010']),
});

reemplazarModulo('infrastructure/cao/caoAuthClient.js', {
  validarToken: async (token) => {
    const u = USUARIOS[token];
    if (!u) { const e = new Error('Sesión inválida'); e.status = 401; e.code = 'UNAUTHORIZED'; throw e; }
    return u;
  },
  mantenerSesionActiva: () => {},
});
reemplazarModulo('infrastructure/db/connection.js', crearStub('bd'));
reemplazarModulo('infrastructure/cati/catiClient.js', crearStub('cati'));
reemplazarModulo('infrastructure/storage/blobClient.js', crearStub('blob'));
reemplazarModulo('infrastructure/n8n/n8nVisionClient.js', crearStub('n8n'));
reemplazarModulo('infrastructure/accesoTienda/filtroTienda.js', { modo: 'bloquear', registrar: () => {} });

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

/** Devuelve { status, cuerpo (texto), json }. */
async function llamar(metodo, ruta, token, { headers = {}, body } = {}) {
  const opciones = { method: metodo, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...headers } };
  if (metodo !== 'GET') {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(`${base}${ruta}`, opciones);
  const cuerpo = await res.text();
  let json = null;
  try { json = JSON.parse(cuerpo); } catch { /* no es JSON */ }
  return { status: res.status, cuerpo, json };
}

test('A6: /pruebas/limpieza no está montado (404) aunque PRUEBAS_HABILITADAS=true', async (t) => {
  t.mock.method(console, 'error', () => {});
  const r = await llamar('POST', '/pruebas/limpieza', 'analista', { body: { corridaId: '3f2b8c1e-5d4a-4b7c-9e1f-0a1b2c3d4e5f' } });
  assert.equal(r.status, 404);
  assert.equal(r.json?.error?.code, 'NOT_FOUND');
  assert.deepEqual(accesos, { bd: 0, cati: 0, blob: 0 });
});

test('el encabezado X-Corrida-Prueba se ignora: no produce CORRIDA_PRUEBA_INVALIDA', async (t) => {
  t.mock.method(console, 'error', () => {});
  const r = await llamar('GET', '/planogramas', 'analista', { headers: { 'X-Corrida-Prueba': 'basura' } });
  assert.notEqual(r.json?.error?.code, 'CORRIDA_PRUEBA_INVALIDA');
});
