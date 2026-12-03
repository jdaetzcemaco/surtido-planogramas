const test = require('node:test');
const assert = require('node:assert/strict');

process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
const { mapearUsuario } = require('../../src/infrastructure/cao/caoAuthClient');

const diez = Array.from({ length: 10 }, (_, i) => `PLA${String(i + 1).padStart(3, '0')}`);
const cuerpo = () => ({
  token: 'secreto',
  user: '100702',
  username: 'DAVID VENTURA',
  perfiles: [
    { cod_perfil: 'PCOMER-EST', perfil: 'P. Comercial estandarizado', permisos: diez },
    { cod_perfil: 'TIENDA-EST', permisos: ['PLA009', 'PLA011'] },
  ],
  tiendas: [{ cod_tienda: 'T004', nombre: 'Zona 4', cod_tipo: 1 }],
});

test('permisos es la unión sin duplicados de todos los perfiles', () => {
  const u = mapearUsuario(cuerpo(), null);
  assert.deepEqual([...u.permisos].sort(), [...diez, 'PLA011'].sort());
  assert.equal(u.permisos.length, 11);
});

test('no expone cao ni token', () => {
  const u = mapearUsuario(cuerpo(), null);
  assert.ok(!('cao' in u));
  assert.ok(!('token' in u));
});

test('el usuario normalizado está congelado', () => {
  const u = mapearUsuario(cuerpo(), null);
  assert.ok(Object.isFrozen(u));
  assert.ok(Object.isFrozen(u.permisos));
  assert.ok(Object.isFrozen(u.perfiles));
  assert.ok(Object.isFrozen(u.perfiles[0]));
  assert.ok(Object.isFrozen(u.perfiles[0].permisos));
});

test('identidad, nombre y tiendas', () => {
  const u = mapearUsuario(cuerpo(), null);
  assert.equal(u.numeroEmpleado, '100702');
  assert.equal(u.nombre, 'DAVID VENTURA');
  assert.deepEqual(u.tiendas, [{ cod_tienda: 'T004', nombre: 'Zona 4', cod_tipo: 1 }]);
});

test('tiendas se mapean a campos conocidos y cada elemento queda congelado', () => {
  const c = cuerpo();
  c.tiendas = [{ cod_tienda: 'T004', nombre: 'Zona 4', cod_tipo: 1, extra: 'x' }];
  const u = mapearUsuario(c, null);
  assert.deepEqual(u.tiendas, [{ cod_tienda: 'T004', nombre: 'Zona 4', cod_tipo: 1 }]);
  assert.ok(Object.isFrozen(u.tiendas));
  assert.ok(Object.isFrozen(u.tiendas[0]));
});

// ─── H4/H5 (T3): timeouts, falla cerrada y keepalive seguro ──────────────────────────────────────
const util = require('node:util');
const { validarToken, mantenerSesionActiva, TIMEOUT_CAO_MS } = require('../../src/infrastructure/cao/caoAuthClient');

const MENSAJE_CAO = 'No se pudo validar la sesión: CAO no está disponible';
const jwt = (payload, firma = 'f') =>
  `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${firma}`;

// AbortSignal.timeout controlado: registra los `ms` y devuelve una señal que la prueba vence a mano.
function controlarTimeout(t) {
  const ctl = new AbortController();
  const ms = [];
  t.mock.method(AbortSignal, 'timeout', (v) => { ms.push(v); return ctl.signal; });
  const vencer = () => ctl.abort(new DOMException('vencido', 'TimeoutError'));
  return { ms, vencer, signal: ctl.signal };
}
const alAbortar = (signal) => new Promise((_, rej) => {
  if (signal.aborted) rej(signal.reason); else signal.addEventListener('abort', () => rej(signal.reason));
});
const colgar = (_url, init) => alAbortar(init.signal);
const esperarTick = () => new Promise((r) => setImmediate(r));
const respuestaOk = (texto) => ({ ok: true, status: 200, text: async () => texto });

test('A-01 CAO colgado: validarToken → 503 sin details, causa TimeoutError, no se cachea', async (t) => {
  const { ms, vencer } = controlarTimeout(t);
  const fetchMock = t.mock.method(globalThis, 'fetch', colgar);
  const token = jwt({ user: '1' }, 'a01');

  const promesa = validarToken(token).then(() => null, (e) => e);
  await esperarTick();
  vencer();
  const err = await promesa;

  assert.equal(err.status, 503);
  assert.equal(err.code, 'SERVICE_UNAVAILABLE');
  assert.equal(err.message, MENSAJE_CAO);
  assert.equal(err.details, undefined);
  assert.equal(err.cause.name, 'TimeoutError');
  assert.deepEqual(ms, [5000]);

  // No quedó en caché: la segunda llamada vuelve a ir a CAO.
  const segunda = validarToken(token).then(() => null, (e) => e);
  await esperarTick();
  assert.equal(fetchMock.mock.calls.length, 2);
  await segunda; // la señal ya venció: falla de inmediato
});

test('A-02 CAO responde 200 pero el cuerpo se corta al vencer: 503 (no 401) y sin caché', async (t) => {
  const { vencer, signal } = controlarTimeout(t);
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, status: 200,
    text: () => alAbortar(signal),
  }));
  const token = jwt({ user: '1' }, 'a02');

  const promesa = validarToken(token).then(() => null, (e) => e);
  await esperarTick();
  vencer();
  const err = await promesa;
  assert.equal(err.status, 503);
  assert.match(err.cause.message, /cuerpo ilegible \(TimeoutError\)/);

  // Sin caché: la segunda llamada vuelve a ir a CAO (su señal ya venció, falla de inmediato).
  const segunda = validarToken(token).then(() => null, (e) => e);
  await esperarTick();
  assert.equal(fetchMock.mock.calls.length, 2);
  await segunda;
});

test('A-03 CAO responde 200 con cuerpo no JSON, vacío o no objeto: 503, nunca usa los claims', async (t) => {
  controlarTimeout(t);
  for (const [i, texto] of ['<html>Mantenimiento</html>', '', '[]', 'null', '42', '"texto"'].entries()) {
    t.mock.method(globalThis, 'fetch', async () => respuestaOk(texto));
    const err = await validarToken(jwt({ user: '999999' }, `a03-${i}`)).then(() => null, (e) => e);
    assert.equal(err?.status, 503, `cuerpo ${JSON.stringify(texto)}`);
    assert.equal(err.message, MENSAJE_CAO);
  }
});

test('regresión: 200 válido → usuario; 401 de CAO → 401; 503 de CAO → 503 con mensaje fijo', async (t) => {
  controlarTimeout(t);
  t.mock.method(globalThis, 'fetch', async () => respuestaOk(JSON.stringify(cuerpo())));
  const usuario = await validarToken(jwt({}, 'ok'));
  assert.equal(usuario.numeroEmpleado, '100702');

  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 401, text: async () => '' }));
  const e401 = await validarToken(jwt({}, 'r401')).then(() => null, (e) => e);
  assert.equal(e401.status, 401);

  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 503, text: async () => '' }));
  const e503 = await validarToken(jwt({}, 'r503')).then(() => null, (e) => e);
  assert.equal(e503.status, 503);
  assert.equal(e503.message, MENSAJE_CAO);
  assert.ok(!e503.message.includes('503'));
  assert.equal(e503.details, undefined);
});

test('A-04 keepalive colgado: resuelve sin rechazar, mantiene la caché y permite reintentar', async (t) => {
  const { ms, vencer } = controlarTimeout(t);
  const token = jwt({ user: '1' }, 'a04');
  const fetchValido = t.mock.method(globalThis, 'fetch', async () => respuestaOk(JSON.stringify(cuerpo())));
  await validarToken(token); // queda cacheado
  fetchValido.mock.restore();
  const warn = t.mock.method(console, 'warn', () => {});

  const fetchKeepalive = t.mock.method(globalThis, 'fetch', colgar);
  const noManejadas = [];
  const alRechazar = (e) => noManejadas.push(e);
  process.on('unhandledRejection', alRechazar);
  try {
    const promesa = mantenerSesionActiva(token);
    await esperarTick();
    vencer();
    assert.equal(await promesa, undefined);
    await esperarTick();
  } finally {
    process.off('unhandledRejection', alRechazar);
  }
  assert.deepEqual(noManejadas, []);
  assert.deepEqual(ms, [5000, 5000]); // A-19: validar y keepalive

  // El token sigue en caché: validarToken no llama a fetch.
  await validarToken(token);
  assert.equal(fetchKeepalive.mock.calls.length, 1);
  // ultimoKeepAlive se borró: un segundo keepalive sí vuelve a llamar a fetch (señal ya vencida).
  await mantenerSesionActiva(token);
  assert.equal(fetchKeepalive.mock.calls.length, 2);

  assert.ok(warn.mock.calls.length >= 1);
  assert.ok(!util.inspect(warn.mock.calls.map((c) => c.arguments)).includes(token));
});

test('A-19 CAO: la constante exportada es 5000', () => {
  assert.equal(TIMEOUT_CAO_MS, 5000);
});
