// M-02 (SIP-08): la dueña de una especial con más de una fila en VersionTienda es ambigua → no se resuelve.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// BD falsa inyectada en la caché de módulos antes de cargar el repositorio (sin conexión real).
const rutaConexion = require.resolve('../../src/infrastructure/db/connection');
const filas = {
  VersionTienda: [
    { planograma_version_id: 1, tienda_id: 10 },
    { planograma_version_id: 2, tienda_id: 20 },
    { planograma_version_id: 2, tienda_id: 21 },
  ],
  Tienda: [{ id: 30, codigo: 'T030' }, { id: 20, codigo: 'T020' }],
};
function dbFalsa(tabla) {
  const q = { whereIn() { return q; }, select() { return Promise.resolve(filas[tabla]); } };
  return q;
}
require.cache[rutaConexion] = { id: rutaConexion, filename: rutaConexion, loaded: true, exports: dbFalsa };
const { tiendasDeEspeciales } = require(path.resolve(__dirname, '../../src/infrastructure/repositories/tiendasEspeciales'));

test('una sola fila: esa es la dueña; varias filas: sin dueña (no cae al sufijo del código)', async () => {
  const mapa = await tiendasDeEspeciales([
    { id: 1, codigo: 'X-T030' },
    { id: 2, codigo: 'X-T020' }, // el sufijo apunta a la tienda 20, pero hay dos filas: ambigua
  ]);
  assert.equal(mapa.get(1), 10);
  assert.equal(mapa.has(2), false);
});

test('sin filas se resuelve por el sufijo del código; sin coincidencia, sin dueña', async () => {
  filas.VersionTienda = [];
  const mapa = await tiendasDeEspeciales([{ id: 5, codigo: 'X-T030' }, { id: 6, codigo: 'X-NADA' }]);
  assert.equal(mapa.get(5), 30);
  assert.equal(mapa.has(6), false);
});
