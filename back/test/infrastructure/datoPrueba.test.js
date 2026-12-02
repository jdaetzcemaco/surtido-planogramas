const test   = require('node:test');
const assert = require('node:assert/strict');
const { registrarSiHayCorrida, borrarMarcaHuerfana } = require('../../src/infrastructure/repositories/datoPrueba');
const { ejecutarConContexto } = require('../../src/infrastructure/http/contextoSolicitud');

/** trx falso: registra cada tabla consultada y las operaciones encadenadas. */
function trxFalso({ rechazaInsert } = {}) {
  const ops = [];
  const trx = (tabla) => {
    const q = {
      insert: async (fila) => { ops.push({ tabla, op: 'insert', fila }); if (rechazaInsert) throw rechazaInsert; },
      where: (c) => { ops.push({ tabla, op: 'where', c }); return q; },
      del: async () => { ops.push({ tabla, op: 'del' }); return 1; },
    };
    return q;
  };
  trx.ops = ops;
  return trx;
}

const CORRIDA = { id: '11111111-1111-4111-8111-111111111111', usuario: '42' };

test('sin contexto o sin corridaPrueba: no toca el trx y devuelve false', async () => {
  const trx = trxFalso();
  assert.equal(await registrarSiHayCorrida(trx, 'Tienda', 5, undefined), false);
  assert.equal(await registrarSiHayCorrida(trx, 'Tienda', 5, {}), false);
  assert.equal(trx.ops.length, 0);
});

test('con corrida: un insert en DatoPrueba con clave string', async () => {
  const trx = trxFalso();
  assert.equal(await registrarSiHayCorrida(trx, 'Tienda', 5, { corridaPrueba: CORRIDA }), true);
  assert.deepEqual(trx.ops, [{
    tabla: 'DatoPrueba', op: 'insert',
    fila: { corrida: CORRIDA.id, tabla: 'Tienda', clave: '5', creado_por: '42' },
  }]);
});

test('toma la corrida del contextoSolicitud cuando no se pasa explícita', async () => {
  const trx = trxFalso();
  await ejecutarConContexto({ corridaPrueba: CORRIDA }, () => registrarSiHayCorrida(trx, 'Producto', 'SKU-1'));
  assert.equal(trx.ops[0].fila.clave, 'SKU-1');
  const trx2 = trxFalso();
  await ejecutarConContexto({}, () => registrarSiHayCorrida(trx2, 'Producto', 'SKU-1'));
  assert.equal(trx2.ops.length, 0);
});

test('violación de unicidad (2627/2601) → 409 CORRIDA_PRUEBA_CONFLICTO sin SQL', async () => {
  for (const err of [
    Object.assign(new Error('Violation of UNIQUE KEY constraint UX_DatoPrueba_clave'), { number: 2627 }),
    Object.assign(new Error('x UX_DatoPrueba_clave'), { originalError: { info: { number: 2601 } } }),
  ]) {
    await assert.rejects(
      registrarSiHayCorrida(trxFalso({ rechazaInsert: err }), 'Tienda', 1, { corridaPrueba: CORRIDA }),
      (e) => e.status === 409 && e.code === 'CORRIDA_PRUEBA_CONFLICTO' && !e.message.includes('UX_DatoPrueba'),
    );
  }
});

test('otros errores se relanzan tal cual', async () => {
  const original = new Error('timeout');
  await assert.rejects(
    registrarSiHayCorrida(trxFalso({ rechazaInsert: original }), 'Tienda', 1, { corridaPrueba: CORRIDA }),
    (e) => e === original,
  );
});

test('borrarMarcaHuerfana borra por (tabla, clave)', async () => {
  const trx = trxFalso();
  await borrarMarcaHuerfana(trx, 'Producto', 'SKU-1');
  assert.deepEqual(trx.ops, [
    { tabla: 'DatoPrueba', op: 'where', c: { tabla: 'Producto', clave: 'SKU-1' } },
    { tabla: 'DatoPrueba', op: 'del' },
  ]);
});
