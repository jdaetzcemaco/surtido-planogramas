const test   = require('node:test');
const assert = require('node:assert/strict');
const { leerObligatoriaEnumerada, mensajeVariablesInvalidas } = require('../../src/config/variablesObligatorias');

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
