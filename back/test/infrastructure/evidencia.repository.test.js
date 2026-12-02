// C-08: buscarPorId trae el código de la tienda con un select explícito (id y created_at de la evidencia).
const test = require('node:test');
const assert = require('node:assert/strict');
const knex = require('knex');

const { consultaBuscarPorId, mapEvidencia } = require('../../src/infrastructure/repositories/evidencia.repository');

test('buscarPorId: left join con Tienda, código como tienda_codigo y filtro por el id de la evidencia', () => {
  const conexion = knex({ client: 'mssql' }); // sin conexión: solo arma el SQL
  const { sql, bindings } = consultaBuscarPorId(conexion, 7).toSQL();
  assert.match(sql, /left join \[Tienda\] on \[Tienda\]\.\[id\] = \[EvidenciaImplementacion\]\.\[tienda_id\]/);
  assert.ok(sql.includes('[EvidenciaImplementacion].*'));
  assert.ok(sql.includes('[Tienda].[codigo] as [tienda_codigo]'));
  assert.ok(sql.includes('where [EvidenciaImplementacion].[id] = ?'));
  assert.ok(bindings.includes(7));
  return conexion.destroy();
});

test('mapEvidencia toma id y created_at de la evidencia y expone tiendaCodigo', () => {
  const fila = { id: 7, created_at: new Date(0), tienda_codigo: 'T002', tienda_id: 12 };
  const e = mapEvidencia(fila);
  assert.equal(e.id, 7);
  assert.equal(e.createdAt, fila.created_at);
  assert.equal(e.tiendaCodigo, 'T002');
  assert.equal(mapEvidencia({ id: 1 }).tiendaCodigo, null);
});
