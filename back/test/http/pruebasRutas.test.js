// SIP-13 (C12, A11, A12): autorización y validación de /pruebas y del encabezado X-Corrida-Prueba por HTTP.
// CAO/BD/CATI/Blob falsos: cualquier acceso a BD cuenta y falla.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

process.env.NODE_ENV = 'test';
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

const ID = '3f2b8c1e-5d4a-4b7c-9e1f-0a1b2c3d4e5f';

test('/pruebas/* exige sesión (401) y regla A (403) sin tocar BD', async (t) => {
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  contando = true;
  try {
    for (const ruta of ['/pruebas/fixtures', '/pruebas/limpieza']) {
      assert.equal((await llamar('POST', ruta, null)).status, 401, `sin token ${ruta}`);
      const prohibido = await llamar('POST', ruta, 'tienda', { headers: { 'X-Corrida-Prueba': ID }, body: { corridaId: ID } });
      assert.equal(prohibido.status, 403, `regla I ${ruta}`);
    }
    assert.equal(accesos.bd + accesos.cati + accesos.blob, 0);
  } finally { contando = false; }
});

test('encabezado inválido en cualquier ruta → 400 CORRIDA_PRUEBA_INVALIDA sin tocar BD', async (t) => {
  t.mock.method(console, 'error', () => {});
  contando = true;
  try {
    const r = await llamar('GET', '/planogramas', 'analista', { headers: { 'X-Corrida-Prueba': 'basura' } });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'CORRIDA_PRUEBA_INVALIDA');
    assert.ok(!r.cuerpo.includes('basura'));
    assert.equal(accesos.bd, 0);
  } finally { contando = false; }
});

test('A11: fixtures sin encabezado → 400 CORRIDA_PRUEBA_REQUERIDA sin tocar BD', async (t) => {
  t.mock.method(console, 'error', () => {});
  contando = true;
  try {
    const r = await llamar('POST', '/pruebas/fixtures', 'analista');
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'CORRIDA_PRUEBA_REQUERIDA');
    assert.equal(accesos.bd, 0);
  } finally { contando = false; }
});

test('limpieza con cuerpo vacío o clave extra → 400 VALIDATION_ERROR sin tocar BD', async (t) => {
  t.mock.method(console, 'error', () => {});
  contando = true;
  try {
    for (const body of [{}, { corridaId: ID, todo: true }]) {
      const r = await llamar('POST', '/pruebas/limpieza', 'analista', { body });
      assert.equal(r.status, 400);
      assert.equal(r.json.error.code, 'VALIDATION_ERROR');
    }
    assert.equal(accesos.bd, 0);
  } finally { contando = false; }
});
