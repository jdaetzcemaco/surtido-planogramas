const test   = require('node:test');
const assert = require('node:assert/strict');
const { limpiarDatos } = require('../../src/domain/pruebas/pruebas.usecases');

const CORRIDA = '11111111-1111-4111-8111-111111111111';

function armar({ registrados, eliminarFalla = false, blobsFallan = [] } = {}) {
  const llamadas = { obtener: [], listar: [], eliminarDatos: [], blobs: [] };
  const repo = {
    obtenerRegistrados: async (a) => { llamadas.obtener.push(a); return registrados; },
    listarBlobs: async (f) => { llamadas.listar.push(f); return [{ container: 'c', blobPath: 'a' }, { container: 'c', blobPath: 'b' }]; },
    eliminarDatos: async (f) => {
      llamadas.eliminarDatos.push(f);
      if (eliminarFalla) throw new Error('boom');
      return { planogramas: 1, tiendas: 0, productos: 0, accesorios: 0 };
    },
  };
  const blobStorage = {
    eliminar: async (b) => { llamadas.blobs.push(b.blobPath); if (blobsFallan.includes(b.blobPath)) throw new Error('x'); },
  };
  return { repo, blobStorage, llamadas };
}

const pedido = (extra) => ({
  corridaId: CORRIDA, usuario: '42', planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [], ...extra,
});

test('A2/A3/A4: ids no registrados van a ignorados y no llegan al repositorio', async () => {
  const { repo, blobStorage, llamadas } = armar({
    registrados: { planogramaIds: [1], tiendaIds: [2], skus: ['A'], accesorioIds: [3] },
  });
  const r = await limpiarDatos(repo, blobStorage, pedido({
    planogramaIds: [1, 99], tiendaIds: [2, 98], skus: ['A', 'REAL'], accesorioIds: [3, 97],
  }));
  assert.deepEqual(r.ignorados, { planogramaIds: [99], tiendaIds: [98], skus: ['REAL'], accesorioIds: [97] });
  for (const f of [llamadas.listar[0], llamadas.eliminarDatos[0]]) {
    assert.deepEqual(f.planogramaIds, [1]);
    assert.deepEqual(f.tiendaIds, [2]);
    assert.deepEqual(f.skus, ['A']);
    assert.deepEqual(f.accesorioIds, [3]);
    assert.equal(f.corridaId, CORRIDA);
    assert.equal(f.usuario, '42');
  }
});

test('A1/A5: sin registros → CORRIDA_NO_ENCONTRADA y no toca BD ni blobs', async () => {
  const { repo, blobStorage, llamadas } = armar({
    registrados: { planogramaIds: [], tiendaIds: [], skus: [], accesorioIds: [] },
  });
  await assert.rejects(
    limpiarDatos(repo, blobStorage, pedido({ planogramaIds: [1] })),
    (e) => e.status === 404 && e.code === 'CORRIDA_NO_ENCONTRADA',
  );
  assert.deepEqual(llamadas.obtener, [{ corridaId: CORRIDA, usuario: '42' }]);
  assert.equal(llamadas.listar.length, 0);
  assert.equal(llamadas.eliminarDatos.length, 0);
  assert.equal(llamadas.blobs.length, 0);
});

test('C4/A14: si eliminarDatos falla no se borra ningún blob y el error se propaga', async () => {
  const { repo, blobStorage, llamadas } = armar({
    registrados: { planogramaIds: [1], tiendaIds: [], skus: [], accesorioIds: [] }, eliminarFalla: true,
  });
  await assert.rejects(limpiarDatos(repo, blobStorage, pedido({ planogramaIds: [1] })), /boom/);
  assert.equal(llamadas.blobs.length, 0);
});

test('un blob que falla al borrar queda en blobsConError', async () => {
  const { repo, blobStorage } = armar({
    registrados: { planogramaIds: [1], tiendaIds: [], skus: [], accesorioIds: [] }, blobsFallan: ['b'],
  });
  const r = await limpiarDatos(repo, blobStorage, pedido({ planogramaIds: [1] }));
  assert.deepEqual(r.blobsConError, ['b']);
  assert.equal(r.blobs, 1);
  assert.equal(r.planogramas, 1);
});

test('A17: corrida con solo un SKU registrado y pedido → eliminarDatos recibe ese SKU', async () => {
  const { repo, blobStorage, llamadas } = armar({
    registrados: { planogramaIds: [], tiendaIds: [], skus: ['SKU-X'], accesorioIds: [] },
  });
  await limpiarDatos(repo, blobStorage, pedido({ skus: ['SKU-X'] }));
  assert.deepEqual(llamadas.eliminarDatos[0].skus, ['SKU-X']);
});
