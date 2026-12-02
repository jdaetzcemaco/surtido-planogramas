// SIP-13: registro de la corrida, acotado de la limpieza (C8/C9) y fixtures marcados solo si insertan.
const test   = require('node:test');
const assert = require('node:assert/strict');
const knex = require('knex');
const { ejecutarConContexto } = require('../../src/infrastructure/http/contextoSolicitud');
const {
  consultaRegistrados, consultaBorrarMarcasSinEntidad, acotarARegistrados, asegurarProducto, asegurarAccesorio, crearTienda, crearPlanograma,
} = require('../../src/infrastructure/repositories/pruebas.repository');

const CORRIDA = '11111111-1111-4111-8111-111111111111';
const CONTEXTO = { corridaPrueba: { id: CORRIDA, usuario: '42' } };

test('consultaRegistrados filtra por corrida y creado_por con bindings', () => {
  const conexion = knex({ client: 'mssql' });
  const { sql, bindings } = consultaRegistrados(conexion, { corridaId: CORRIDA, usuario: '42' }).toSQL();
  assert.match(sql, /from \[DatoPrueba\]/);
  assert.ok(sql.includes('[corrida] = ?'));
  assert.ok(sql.includes('[creado_por] = ?'));
  assert.deepEqual(bindings, [CORRIDA, '42']);
  return conexion.destroy();
});

for (const [tabla, correlacion] of [
  ['Planograma', /CAST\(\[Planograma\]\.\[id\] AS nvarchar\(50\)\) = \[DatoPrueba\]\.\[clave\]/],
  ['Producto', /\[Producto\]\.\[sku\] = \[DatoPrueba\]\.\[clave\]/],
]) {
  test(`consultaBorrarMarcasSinEntidad(${tabla}): delete acotado por corrida, usuario y tabla con not exists`, () => {
    const conexion = knex({ client: 'mssql' });
    const { sql, bindings } = consultaBorrarMarcasSinEntidad(conexion, { corridaId: CORRIDA, usuario: '42' }, tabla).toSQL();
    assert.match(sql, /^delete from \[DatoPrueba\]/);
    assert.ok(sql.includes('[corrida] = ?') && sql.includes('[creado_por] = ?') && sql.includes('[tabla] = ?'));
    assert.match(sql, /not exists/);
    assert.match(sql, correlacion);
    assert.deepEqual(bindings, [CORRIDA, '42', tabla]);
    assert.ok(!sql.includes(CORRIDA) && !sql.includes("'42'"));
    return conexion.destroy();
  });
}

test('C8: acotarARegistrados quita un id real colado en el filtro', async () => {
  const filas = [
    { tabla: 'Planograma', clave: '10' }, { tabla: 'Tienda', clave: '20' },
    { tabla: 'Producto', clave: 'SKU-MIO' }, { tabla: 'Accesorio', clave: '30' },
  ];
  const conn = () => ({ where: () => ({ select: async () => filas }) });
  const acotado = await acotarARegistrados(conn, {
    corridaId: CORRIDA, usuario: '42',
    planogramaIds: [10, 1], tiendaIds: [20, 2], skus: ['SKU-MIO', 'SKU-REAL'], accesorioIds: [30, 3],
  });
  assert.deepEqual(acotado, {
    corridaId: CORRIDA, usuario: '42', planogramaIds: [10], tiendaIds: [20], skus: ['SKU-MIO'], accesorioIds: [30],
  });
});

/** trx falso: `existe` indica si la entidad ya existe; registra las operaciones por tabla. */
function trxFalso({ existe }) {
  const ops = [];
  const trx = (tabla) => {
    const q = {
      where: () => q,
      first: async () => (existe ? { sku: 'X', id: 99 } : undefined),
      insert: (fila) => {
        ops.push(`${tabla}:insert`);
        const p = Promise.resolve();
        p.returning = async () => [{ id: 5 }];
        return p;
      },
      del: async () => { ops.push(`${tabla}:del`); return 1; },
    };
    return q;
  };
  trx.ops = ops;
  return trx;
}

test('asegurarProducto: si ya existía no toca DatoPrueba (C6)', async () => {
  const trx = trxFalso({ existe: true });
  assert.equal(await ejecutarConContexto(CONTEXTO, () => asegurarProducto(trx, { sku: 'X' })), false);
  assert.deepEqual(trx.ops, []);
});

test('asegurarProducto: si lo inserta borra marca huérfana y registra (C10)', async () => {
  const trx = trxFalso({ existe: false });
  assert.equal(await ejecutarConContexto(CONTEXTO, () => asegurarProducto(trx, { sku: 'X' })), true);
  assert.deepEqual(trx.ops, ['Producto:insert', 'DatoPrueba:del', 'DatoPrueba:insert']);
});

test('asegurarAccesorio: existente no registra; nuevo inserta y registra', async () => {
  const t1 = trxFalso({ existe: true });
  assert.deepEqual(await ejecutarConContexto(CONTEXTO, () => asegurarAccesorio(t1)), { id: 99, insertado: false });
  assert.deepEqual(t1.ops, []);

  const t2 = trxFalso({ existe: false });
  assert.deepEqual(await ejecutarConContexto(CONTEXTO, () => asegurarAccesorio(t2)), { id: 5, insertado: true });
  assert.deepEqual(t2.ops, ['Accesorio:insert', 'DatoPrueba:insert']);
});

test('crearTienda: inserta y marca la tienda con su id en la corrida', async () => {
  const trx = trxFalso({ existe: false });
  assert.equal(await ejecutarConContexto(CONTEXTO, () => crearTienda(trx, 'PMF1-X', 'Tienda X')), 5);
  assert.deepEqual(trx.ops, ['Tienda:insert', 'DatoPrueba:insert']);
});

test('crearPlanograma: inserta, agrega subcategoría y marca el planograma', async () => {
  const trx = trxFalso({ existe: false });
  assert.equal(await ejecutarConContexto(CONTEXTO, () => crearPlanograma(trx, 'P', 'borrador', '42')), 5);
  assert.deepEqual(trx.ops, ['Planograma:insert', 'PlanogramaSubcategoria:insert', 'DatoPrueba:insert']);
});

test('crearTienda/crearPlanograma sin corrida no marcan', async () => {
  const trx = trxFalso({ existe: false });
  await ejecutarConContexto({}, async () => { await crearTienda(trx, 'T', 'T'); await crearPlanograma(trx, 'P', 'borrador', '42'); });
  assert.ok(!trx.ops.includes('DatoPrueba:insert'));
});
