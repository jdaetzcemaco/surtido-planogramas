// C-12: el MERGE es constante, va por bindings y reintenta una vez ante clave duplicada.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearRepositorio, SQL_UPSERT } = require('../../src/infrastructure/repositories/accesoFueraDeTienda.repository');

const fila = (extra = {}) => ({
  numeroEmpleado: '900001', codTiendaPedida: 'T002', tiendasUsuario: 'T001', ruta: '/api/v1/x',
  metodo: 'GET', modo: 'observar', fecha: '2026-12-01', incremento: 1, ahora: new Date('2026-12-01T10:00:00Z'), ...extra,
});

function dbFalsa(respuestas = []) {
  const llamadas = [];
  return { llamadas, raw: async (sql, bindings) => { llamadas.push({ sql, bindings }); const r = respuestas.shift(); if (r) throw r; } };
}

test('mismo SQL en cada llamada y valores en bindings en el orden esperado', async () => {
  const db = dbFalsa();
  const repo = crearRepositorio(db);
  await repo.registrar(fila());
  await repo.registrar(fila({ numeroEmpleado: '900002', incremento: 6 }));
  assert.equal(db.llamadas[0].sql, db.llamadas[1].sql);
  assert.equal(db.llamadas[0].sql, SQL_UPSERT);
  assert.deepEqual(db.llamadas[1].bindings.slice(0, 8), ['900002', 'T002', 'T001', '/api/v1/x', 'GET', 'observar', '2026-12-01', 6]);
  assert.ok(db.llamadas[1].bindings[8] instanceof Date);
});

test('el SQL no interpola valores y termina en punto y coma', () => {
  assert.ok(!SQL_UPSERT.includes('${'));
  assert.ok(SQL_UPSERT.endsWith(';'));
  assert.equal((SQL_UPSERT.match(/\?/g) ?? []).length, 9);
  assert.ok(!/\bDELETE\b/i.test(SQL_UPSERT));
});

test('clave duplicada (2627/2601): reintenta una vez y resuelve', async () => {
  for (const number of [2627, 2601]) {
    const db = dbFalsa([{ number }]);
    await crearRepositorio(db).registrar(fila());
    assert.equal(db.llamadas.length, 2);
  }
});

test('segundo fallo por clave duplicada se propaga', async () => {
  const db = dbFalsa([{ number: 2627 }, { number: 2627 }]);
  await assert.rejects(crearRepositorio(db).registrar(fila()));
  assert.equal(db.llamadas.length, 2);
});

test('otro error no se reintenta y se propaga', async () => {
  const db = dbFalsa([new Error('caída')]);
  await assert.rejects(crearRepositorio(db).registrar(fila()), /caída/);
  assert.equal(db.llamadas.length, 1);
});
