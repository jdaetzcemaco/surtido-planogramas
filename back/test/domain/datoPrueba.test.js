const test   = require('node:test');
const assert = require('node:assert/strict');
const {
  duenoCorrida, registradosVacios, separarPorRegistro,
  errorCorridaNoEncontrada, errorSinUsuario, errorCorridaRequerida,
} = require('../../src/domain/pruebas/datoPrueba.entity');

test('separarPorRegistro: intersección mixta por tipo, conserva el orden de lo pedido', () => {
  const { permitidos, ignorados } = separarPorRegistro(
    { planogramaIds: [3, 1, 2], tiendaIds: [9, 8], skus: ['B', 'A'], accesorioIds: [5, 6] },
    { planogramaIds: [1, 3], tiendaIds: [8], skus: ['A'], accesorioIds: [] },
  );
  assert.deepEqual(permitidos, { planogramaIds: [3, 1], tiendaIds: [8], skus: ['A'], accesorioIds: [] });
  assert.deepEqual(ignorados, { planogramaIds: [2], tiendaIds: [9], skus: ['B'], accesorioIds: [5, 6] });
});

test('separarPorRegistro: ids como texto coinciden con números', () => {
  const { permitidos } = separarPorRegistro({ planogramaIds: [5] }, { planogramaIds: ['5'] });
  assert.deepEqual(permitidos.planogramaIds, [5]);
});

test('separarPorRegistro: SKU con espacios coincide; distinta capitalización no', () => {
  const r = separarPorRegistro({ skus: [' SKU-1 ', 'sku-1'] }, { skus: ['SKU-1'] });
  assert.deepEqual(r.permitidos.skus, [' SKU-1 ']);
  assert.deepEqual(r.ignorados.skus, ['sku-1']);
});

test('separarPorRegistro: listas ausentes equivalen a vacías', () => {
  const r = separarPorRegistro({}, {});
  assert.deepEqual(r.permitidos, { planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [] });
  assert.deepEqual(r.ignorados, { planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [] });
});

test('registradosVacios', () => {
  assert.equal(registradosVacios({ planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [] }), true);
  assert.equal(registradosVacios({}), true);
  assert.equal(registradosVacios({ skus: ['A'] }), false);
});

test('duenoCorrida usa solo numeroEmpleado', () => {
  assert.equal(duenoCorrida({ numeroEmpleado: 123 }), '123');
  assert.equal(duenoCorrida({}), null);
  assert.equal(duenoCorrida({ numeroEmpleado: '' }), null);
  assert.equal(duenoCorrida({ numeroEmpleado: null }), null);
  assert.equal(duenoCorrida(undefined), null);
  assert.equal(duenoCorrida({ usuario: 'ana', id: 7 }), null);
});

test('errores de dominio con status y código del contrato', () => {
  const e1 = errorCorridaNoEncontrada(); assert.equal(e1.status, 404); assert.equal(e1.code, 'CORRIDA_NO_ENCONTRADA');
  const e2 = errorSinUsuario();          assert.equal(e2.status, 403); assert.equal(e2.code, 'CORRIDA_PRUEBA_SIN_USUARIO');
  const e3 = errorCorridaRequerida();    assert.equal(e3.status, 400); assert.equal(e3.code, 'CORRIDA_PRUEBA_REQUERIDA');
});
