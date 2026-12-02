// C-13 (SIP-08): el esquema de promover acota tiendaIds para evitar el whereIn de >2100 parámetros.
const test = require('node:test');
const assert = require('node:assert/strict');
const { schemaPromover } = require('../../src/application/versiones/versiones.controller');

const ids = (n) => Array.from({ length: n }, (_, i) => i + 1);

test('promover a piloto: 500 ids válido, 501 rechazado', () => {
  assert.equal(schemaPromover.validate({ estadoDestino: 'piloto', tiendaIds: ids(500) }).error, undefined);
  assert.ok(schemaPromover.validate({ estadoDestino: 'piloto', tiendaIds: ids(501) }).error);
});

test('promover a piloto: duplicados rechazados', () => {
  assert.ok(schemaPromover.validate({ estadoDestino: 'piloto', tiendaIds: [5, 5] }).error);
  assert.equal(schemaPromover.validate({ estadoDestino: 'piloto', tiendaIds: [5] }).error, undefined);
});

test('promover a piloto exige tiendaIds; publicado no', () => {
  assert.ok(schemaPromover.validate({ estadoDestino: 'piloto' }).error);
  assert.equal(schemaPromover.validate({ estadoDestino: 'publicado' }).error, undefined);
});
