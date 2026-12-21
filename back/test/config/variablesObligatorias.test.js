const test   = require('node:test');
const assert = require('node:assert/strict');
const { leerObligatoriaEnumerada, leerObligatoriaExacta, mensajeVariablesInvalidas } = require('../../src/config/variablesObligatorias');

const VALIDOS = ['observar', 'bloquear'];

test('leerObligatoriaEnumerada acepta valores válidos y los normaliza', () => {
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, { X: 'observar' }), 'observar');
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, { X: ' BLOQUEAR ' }), 'bloquear');
});

test('leerObligatoriaEnumerada devuelve null si falta, está vacía o es inválida (sin fallback)', () => {
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, {}), null);
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, { X: '' }), null);
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, { X: 'bloqear' }), null);
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, { X: '*' }), null);
  assert.equal(leerObligatoriaEnumerada('X', VALIDOS, undefined), null);
});

test('mensajeVariablesInvalidas incluye el nombre y nunca el valor', () => {
  const valor = 'valor-secreto';
  assert.equal(leerObligatoriaEnumerada('FILTRO_TIENDA', VALIDOS, { FILTRO_TIENDA: valor }), null);
  const msg = mensajeVariablesInvalidas(['FILTRO_TIENDA']);
  assert.ok(msg.includes('FILTRO_TIENDA'));
  assert.ok(!msg.includes(valor));
});

const ENTORNOS = ['development', 'test', 'production'];

test('leerObligatoriaExacta acepta solo los valores exactos', () => {
  for (const v of ENTORNOS) assert.equal(leerObligatoriaExacta('NODE_ENV', ENTORNOS, { NODE_ENV: v }), v);
});

test('leerObligatoriaExacta rechaza ausentes, vacíos y variantes (sin trim ni minúsculas)', () => {
  for (const v of [undefined, '', 'Production', 'PRODUCTION', ' production ', 'prod']) {
    assert.equal(leerObligatoriaExacta('NODE_ENV', ENTORNOS, { NODE_ENV: v }), null, String(v));
  }
  assert.equal(leerObligatoriaExacta('NODE_ENV', ENTORNOS, undefined), null);
  assert.equal(leerObligatoriaExacta('NODE_ENV', ENTORNOS, { NODE_ENV: 1 }), null);
});

test('leerObligatoriaExacta no lee process.env', () => {
  const previo = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(leerObligatoriaExacta('NODE_ENV', ENTORNOS, {}), null);
  } finally {
    if (previo === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previo;
  }
});

// H3b: SESION_TRANSPORTE es opcional (defecto mixto), pero un valor escrito e inválido no cae al defecto.
test('leerOpcionalEnumerada: ausente o vacía → defecto; válida → normalizada; inválida → null', () => {
  const { leerOpcionalEnumerada } = require('../../src/config/variablesObligatorias');
  const leer = (valor) => leerOpcionalEnumerada('SESION_TRANSPORTE', ['mixto', 'cookie'], 'mixto', { SESION_TRANSPORTE: valor });
  assert.equal(leer(undefined), 'mixto');
  assert.equal(leer(''), 'mixto');
  assert.equal(leer('  '), 'mixto');
  assert.equal(leer('cookie'), 'cookie');
  assert.equal(leer(' Cookie '), 'cookie');
  assert.equal(leer('bearer'), null);
  assert.equal(leer('cookies'), null);
});
