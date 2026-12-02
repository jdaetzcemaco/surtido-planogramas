// SIP-13: los 4 repositorios de creación marcan lo creado en DatoPrueba dentro del mismo trx.
const test   = require('node:test');
const assert = require('node:assert/strict');
const { ejecutarConContexto } = require('../../src/infrastructure/http/contextoSolicitud');
const { insertarPlanograma } = require('../../src/infrastructure/repositories/planograma.repository');
const { insertarTienda }     = require('../../src/infrastructure/repositories/tienda.repository');
const { insertarAccesorio }  = require('../../src/infrastructure/repositories/accesorio.repository');
const { insertarProductoCati } = require('../../src/infrastructure/repositories/producto.repository');

const CORRIDA = { id: '11111111-1111-4111-8111-111111111111', usuario: '42' };
const CONTEXTO = { corridaPrueba: CORRIDA };

/** trx falso: registra el orden de operaciones por tabla; los INSERT devuelven id 7 con `.returning`. */
function trxFalso({ rechazaMarca = false } = {}) {
  const ops = [];
  const trx = (tabla) => {
    const q = {
      insert: (fila) => {
        ops.push({ tabla, op: 'insert', fila });
        const resultado = rechazaMarca && tabla === 'DatoPrueba' ? Promise.reject(new Error('CHECK')) : Promise.resolve();
        resultado.returning = async () => [{ id: 7 }];
        return resultado;
      },
      where: () => q,
      del: async () => { ops.push({ tabla, op: 'del' }); return 1; },
    };
    return q;
  };
  trx.ops = ops;
  return trx;
}

const resumen = (trx) => trx.ops.map((o) => `${o.tabla}:${o.op}`);
const marca = (trx) => trx.ops.find((o) => o.tabla === 'DatoPrueba' && o.op === 'insert')?.fila;

const CASOS = [
  ['planograma', 'Planograma', (trx) => insertarPlanograma(trx, { nombre: 'P' }, ['S1']), '7'],
  ['tienda',     'Tienda',     (trx) => insertarTienda(trx, { codigo: 'T', nombre: 'T' }), '7'],
  ['accesorio',  'Accesorio',  (trx) => insertarAccesorio(trx, { codigo: 'A', nombre: 'A', tipo: 'GANCHO' }), '7'],
];

for (const [nombre, tabla, insertar, clave] of CASOS) {
  test(`${nombre}: con corrida inserta la entidad y luego la marca (misma tabla y clave)`, async () => {
    const trx = trxFalso();
    await ejecutarConContexto(CONTEXTO, () => insertar(trx));
    const ops = resumen(trx);
    assert.equal(ops[ops.length - 1], 'DatoPrueba:insert');
    assert.ok(ops.indexOf(`${tabla}:insert`) < ops.indexOf('DatoPrueba:insert'));
    assert.deepEqual(marca(trx), { corrida: CORRIDA.id, tabla, clave, creado_por: '42' });
  });

  test(`${nombre}: sin corrida no inserta en DatoPrueba`, async () => {
    const trx = trxFalso();
    await ejecutarConContexto({}, () => insertar(trx));
    assert.equal(marca(trx), undefined);
  });

  test(`${nombre}: si la marca falla la función rechaza (la transacción revierte)`, async () => {
    const trx = trxFalso({ rechazaMarca: true });
    await assert.rejects(ejecutarConContexto(CONTEXTO, () => insertar(trx)), /CHECK/);
  });
}

test('producto desde CATI: sin corrida borra la marca huérfana y no inserta (A15)', async () => {
  const trx = trxFalso();
  await ejecutarConContexto({}, () => insertarProductoCati(trx, { sku: 'SKU-1' }));
  assert.deepEqual(resumen(trx), ['Producto:insert', 'DatoPrueba:del']);
});

test('producto desde CATI: con corrida borra la marca huérfana y luego registra, en ese orden', async () => {
  const trx = trxFalso();
  await ejecutarConContexto(CONTEXTO, () => insertarProductoCati(trx, { sku: 'SKU-1' }));
  assert.deepEqual(resumen(trx), ['Producto:insert', 'DatoPrueba:del', 'DatoPrueba:insert']);
  assert.deepEqual(marca(trx), { corrida: CORRIDA.id, tabla: 'Producto', clave: 'SKU-1', creado_por: '42' });
});
