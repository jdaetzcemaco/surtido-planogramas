const test   = require('node:test');
const assert = require('node:assert/strict');
const corridaPrueba = require('../../src/infrastructure/http/middlewares/corridaPrueba');
const { ejecutarConContexto, obtenerContexto } = require('../../src/infrastructure/http/contextoSolicitud');

const ID = '3f2b8c1e-5d4a-4b7c-9e1f-0a1b2c3d4e5f';

/** Ejecuta el middleware con un header y devuelve { err, contexto, req }. */
function correr(header, usuario = { numeroEmpleado: 42 }) {
  const req = { headers: header === undefined ? {} : { 'x-corrida-prueba': header }, usuario };
  let resultado;
  ejecutarConContexto({ tokenCAO: 'tok', usuario }, () => {
    corridaPrueba(req, {}, (err) => { resultado = { err, contexto: obtenerContexto(), req }; });
  });
  return resultado;
}

test('ausente: next() sin argumento y sin corridaPrueba en el contexto', () => {
  const { err, contexto, req } = correr(undefined);
  assert.equal(err, undefined);
  assert.equal(contexto.corridaPrueba, undefined);
  assert.equal(req.corridaPrueba, undefined);
});

test('inválidos → 400 CORRIDA_PRUEBA_INVALIDA sin eco del valor', () => {
  const invalidos = [
    '', 'abc', ` ${ID} `, `${ID}, ${ID}`, `${ID}0`,
    '3f2b8c1e-5d4a-0b7c-9e1f-0a1b2c3d4e5f', // versión 0
    '3f2b8c1e-5d4a-6b7c-9e1f-0a1b2c3d4e5f', // versión 6
  ];
  for (const valor of invalidos) {
    const { err } = correr(valor);
    assert.equal(err.status, 400, JSON.stringify(valor));
    assert.equal(err.code, 'CORRIDA_PRUEBA_INVALIDA');
    assert.ok(valor === '' || !err.message.includes(valor));
    assert.equal(err.details, undefined);
  }
});

test('UUID en mayúsculas: contexto y req con id en minúsculas y usuario = número de empleado', () => {
  const { err, contexto, req } = correr(ID.toUpperCase());
  assert.equal(err, undefined);
  assert.deepEqual(contexto.corridaPrueba, { id: ID, usuario: '42' });
  assert.deepEqual(req.corridaPrueba, { id: ID, usuario: '42' });
  assert.equal(contexto.tokenCAO, 'tok');
});

test('sin numeroEmpleado → 403 CORRIDA_PRUEBA_SIN_USUARIO', () => {
  const { err } = correr(ID, { usuario: 'ana' });
  assert.equal(err.status, 403);
  assert.equal(err.code, 'CORRIDA_PRUEBA_SIN_USUARIO');
});
