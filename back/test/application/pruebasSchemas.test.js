// SIP-13 (C13/A13): esquema estricto de la limpieza de pruebas.
const test   = require('node:test');
const assert = require('node:assert/strict');
const { schemaLimpieza } = require('../../src/application/pruebas/pruebas.controller');
const { validarQueryEstricta } = require('../../src/application/compartido/validacion');

const ID = '3f2b8c1e-5d4a-4b7c-9e1f-0a1b2c3d4e5f';
const validar = (cuerpo) => validarQueryEstricta(schemaLimpieza, cuerpo);

test('mínimo válido: solo corridaId, listas por defecto vacías', () => {
  assert.deepEqual(validar({ corridaId: ID }), {
    corridaId: ID, planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [],
  });
});

test('rechaza corridaId ausente o inválido', () => {
  assert.throws(() => validar({}));
  assert.throws(() => validar({ corridaId: 'abc' }));
  // M1: solo UUID con guiones (sin guiones ni llaves)
  assert.throws(() => validar({ corridaId: ID.replaceAll('-', '') }));
  assert.throws(() => validar({ corridaId: '{' + ID + '}' }));
});

test('rechaza listas fuera de rango o con repetidos', () => {
  const muchos = Array.from({ length: 501 }, (_, i) => i + 1);
  assert.throws(() => validar({ corridaId: ID, planogramaIds: muchos }));
  assert.throws(() => validar({ corridaId: ID, tiendaIds: [2147483648] }));
  assert.throws(() => validar({ corridaId: ID, tiendaIds: [0] }));
  assert.throws(() => validar({ corridaId: ID, skus: ['x'.repeat(51)] }));
  assert.throws(() => validar({ corridaId: ID, planogramaIds: [1, 1] }));
});

test('A13: una clave desconocida es error (no se descarta en silencio)', () => {
  assert.throws(() => validar({ corridaId: ID, todo: true }));
});

test('SKU con espacios se recorta', () => {
  assert.deepEqual(validar({ corridaId: ID, skus: [' A '] }).skus, ['A']);
});
